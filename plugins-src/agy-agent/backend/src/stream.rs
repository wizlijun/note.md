//! Stateful projection from `agy --output-format stream-json` NDJSON frames to
//! note.md's shared `agent_run_core::event::Event` wire contract.
//!
//! Verified on `agy 1.5.20`:
//! - `init` arrives once with `conversation_id` and optional `init.model`.
//! - `step_update` streams `agent_response` `text_delta` chunks across `ACTIVE`
//!   and final `DONE` without repeating prior chunks; `tool` steps transition
//!   `ACTIVE` → `DONE` or `ERROR` under a stable `step_index`.
//! - `result` carries terminal `status` (`SUCCESS`, `ERROR`, `CANCELED`, …) and
//!   already-disjoint `usage` buckets (`input_tokens` excludes `cache_read_tokens`,
//!   `thinking_tokens` is a subset of `output_tokens`).
pub use agent_run_core::event::{Event, RunResult};
use agent_run_core::usage::{Cost, CostKind, Usage};
use std::collections::HashSet;

#[derive(Debug, Default)]
pub struct StreamState {
    model: Option<String>,
    conversation_id: Option<String>,
    seen_tool_steps: HashSet<u64>,
    seen_subagent_steps: HashSet<u64>,
    last_response_step: Option<u64>,
    emitted_text: bool,
    final_message_only: bool,
    terminal_text: String,
    terminal_result: Option<RunResult>,
}

impl StreamState {
    pub fn new(model: Option<String>) -> Self {
        Self {
            model: model
                .map(|m| m.trim().to_string())
                .filter(|m| !m.is_empty()),
            ..Self::default()
        }
    }

    /// Structured machine consumers (such as `next-task-kickoff-v3`) require
    /// only the final post-tool response block rather than pre-tool commentary.
    pub fn for_machine_result(model: Option<String>) -> Self {
        Self {
            final_message_only: true,
            ..Self::new(model)
        }
    }

    pub fn conversation_id(&self) -> Option<&str> {
        self.conversation_id.as_deref()
    }

    pub fn resolved_model(&self) -> Option<&str> {
        self.model.as_deref()
    }

    pub fn tool_steps(&self) -> u64 {
        (self.seen_tool_steps.len() + self.seen_subagent_steps.len()) as u64
    }

    pub fn is_terminal(&self) -> bool {
        self.terminal_result.is_some()
    }

    pub fn result(&self) -> Option<RunResult> {
        self.terminal_result.clone()
    }

    pub fn accept(&mut self, line: &str) -> Vec<Event> {
        self.parse_line(line).into_iter().collect()
    }

    pub fn parse_line(&mut self, line: &str) -> Option<Event> {
        let v: serde_json::Value = serde_json::from_str(line.trim()).ok()?;
        match v.get("event")?.as_str()? {
            "init" => {
                if let Some(cid) = v
                    .get("conversation_id")
                    .and_then(|x| x.as_str())
                    .filter(|s| !s.is_empty())
                {
                    self.conversation_id = Some(cid.to_string());
                }
                if self.model.is_none() {
                    self.model = v
                        .pointer("/init/model")
                        .and_then(|x| x.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string);
                }
                Some(Event::System {
                    subtype: "init".into(),
                })
            }
            "step_update" => self.on_step_update(v.get("step_update")?),
            "result" if !self.is_terminal() => self.on_result(v.get("result")?),
            _ => None,
        }
    }

    fn on_step_update(&mut self, step: &serde_json::Value) -> Option<Event> {
        if self.conversation_id.is_none() {
            if let Some(cid) = step
                .get("conversation_id")
                .and_then(|x| x.as_str())
                .filter(|s| !s.is_empty())
            {
                self.conversation_id = Some(cid.to_string());
            }
        }
        let step_index = step.get("step_index").and_then(|x| x.as_u64()).unwrap_or(0);
        let step_type = step.get("step_type").and_then(|x| x.as_str()).unwrap_or("");

        if let Some(sub) = step.get("subagent_info") {
            if self.seen_subagent_steps.insert(step_index) {
                return Some(Event::ToolUse {
                    name: "Subagent".into(),
                    brief: subagent_brief(sub),
                });
            }
            return None;
        }

        match step_type {
            "agent_response" => {
                let delta = step.get("text_delta").and_then(|x| x.as_str())?;
                if delta.is_empty() {
                    return None;
                }
                let new_block = self
                    .last_response_step
                    .is_some_and(|prev| prev != step_index);
                self.last_response_step = Some(step_index);

                if new_block {
                    if self.final_message_only {
                        self.terminal_text.clear();
                    } else if !self.terminal_text.is_empty() && !self.terminal_text.ends_with('\n')
                    {
                        self.terminal_text.push_str("\n\n");
                    }
                }
                self.terminal_text.push_str(delta);

                let shown = if new_block && self.emitted_text {
                    format!("\n\n{delta}")
                } else {
                    delta.to_string()
                };
                self.emitted_text = true;
                Some(Event::Text { text: shown })
            }
            "tool" => {
                if !self.seen_tool_steps.insert(step_index) {
                    return None;
                }
                let name = step
                    .get("tool_name")
                    .and_then(|x| x.as_str())
                    .or_else(|| step.pointer("/tool_info/name").and_then(|x| x.as_str()))
                    .unwrap_or("tool");
                let brief = step.get("tool_info").map(tool_brief).unwrap_or_default();
                Some(Event::ToolUse {
                    name: name.to_string(),
                    brief,
                })
            }
            _ => None,
        }
    }

    fn on_result(&mut self, res: &serde_json::Value) -> Option<Event> {
        if let Some(cid) = res
            .get("conversation_id")
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
        {
            self.conversation_id = Some(cid.to_string());
        }
        let status = res
            .get("status")
            .and_then(|x| x.as_str())
            .unwrap_or("ERROR");
        let is_error = status != "SUCCESS";
        let response = res.get("response").and_then(|x| x.as_str()).unwrap_or("");
        let error = res.get("error").and_then(|x| x.as_str()).unwrap_or("");

        let text = if is_error {
            if !error.trim().is_empty() {
                error.to_string()
            } else if !response.trim().is_empty() {
                response.to_string()
            } else {
                format!("AGY ended with status {status}")
            }
        } else if self.final_message_only && !self.terminal_text.trim().is_empty() {
            self.terminal_text.clone()
        } else if !response.is_empty() {
            response.to_string()
        } else {
            self.terminal_text.clone()
        };

        let num_turns = res
            .get("num_turns")
            .and_then(|x| x.as_u64())
            .filter(|n| *n > 0);
        let usage = parse_usage(res, self.model.as_deref());
        let out = RunResult {
            is_error,
            result: text,
            session_id: self.conversation_id.clone(),
            num_turns,
            usage,
        };
        self.terminal_result = Some(out.clone());
        Some(Event::Result(out))
    }
}

fn parse_usage(res: &serde_json::Value, model: Option<&str>) -> Option<Usage> {
    let raw = res.get("usage").and_then(|v| v.as_object());
    let reported_cost = res
        .get("total_cost_usd")
        .or_else(|| res.get("cost_usd"))
        .and_then(|v| v.as_f64())
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|amount_usd| Cost {
            amount_usd,
            kind: CostKind::ProviderReported,
            pricing_as_of: None,
        });
    if raw.is_none() && reported_cost.is_none() {
        return None;
    }
    let num = |k: &str| {
        raw.and_then(|u| u.get(k))
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
    };
    let usage = Usage {
        model: model.map(str::to_string),
        input_tokens: num("input_tokens"),
        cache_read_tokens: num("cache_read_tokens"),
        cache_write_tokens: num("cache_write_tokens"),
        output_tokens: num("output_tokens"),
        reasoning_tokens: num("thinking_tokens"),
        // `agy` reports `total_tokens = input_tokens + output_tokens` (omitting
        // `cache_read_tokens`). Leaving `reported_total_tokens` at 0 lets
        // `Usage::total_tokens()` sum the disjoint buckets consistently.
        reported_total_tokens: 0,
        cost: reported_cost,
    };
    (!usage.is_empty()).then_some(usage)
}

fn cap(text: &str) -> String {
    let line = text.lines().next().unwrap_or(text).trim();
    line.chars().take(120).collect()
}

fn tool_brief(info: &serde_json::Value) -> String {
    let Some(params) = info.get("parameters") else {
        return String::new();
    };
    for key in [
        "CommandLine",
        "Path",
        "TargetFile",
        "AbsolutePath",
        "DirectoryPath",
        "SearchPath",
        "Query",
        "query",
        "Url",
        "url",
        "Pattern",
    ] {
        if let Some(val) = params.get(key).and_then(|v| v.as_str()) {
            if !val.trim().is_empty() {
                return cap(val);
            }
        }
    }
    String::new()
}

fn subagent_brief(sub: &serde_json::Value) -> String {
    let Some(list) = sub.get("subagents").and_then(|v| v.as_array()) else {
        return String::new();
    };
    let labels: Vec<&str> = list
        .iter()
        .filter_map(|item| {
            item.get("role")
                .and_then(|r| r.as_str())
                .or_else(|| item.get("type_name").and_then(|t| t.as_str()))
        })
        .collect();
    cap(&labels.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn streams_active_and_done_deltas_without_duplication_and_normalizes_disjoint_usage() {
        let mut s = StreamState::new(None);
        assert_eq!(
            s.parse_line(
                r#"{"event":"init","conversation_id":"c-1","init":{"cwd":"/v","model":"gemini-3.8-flash-medium","permission_mode":"strict"}}"#
            ),
            Some(Event::System {
                subtype: "init".into()
            })
        );
        assert_eq!(s.conversation_id(), Some("c-1"));
        assert_eq!(s.resolved_model(), Some("gemini-3.8-flash-medium"));

        assert_eq!(
            s.parse_line(
                r#"{"event":"step_update","step_update":{"conversation_id":"c-1","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"1, 2,"}}"#
            ),
            Some(Event::Text {
                text: "1, 2,".into()
            })
        );
        assert_eq!(
            s.parse_line(
                r#"{"event":"step_update","step_update":{"conversation_id":"c-1","step_index":1,"state":"DONE","step_type":"agent_response","text_delta":" 3\n"}}"#
            ),
            Some(Event::Text { text: " 3\n".into() })
        );

        let Some(Event::Result(res)) = s.parse_line(
            r#"{"event":"result","result":{"conversation_id":"c-1","status":"SUCCESS","response":"1, 2, 3\n","num_turns":1,"usage":{"input_tokens":2651,"output_tokens":39,"thinking_tokens":21,"cache_read_tokens":8011,"total_tokens":2690}}}"#,
        ) else {
            panic!("expected terminal result");
        };
        assert!(!res.is_error);
        assert_eq!(res.result, "1, 2, 3\n");
        assert_eq!(res.session_id.as_deref(), Some("c-1"));
        let usage = res.usage.expect("usage");
        assert_eq!(usage.model.as_deref(), Some("gemini-3.8-flash-medium"));
        assert_eq!(usage.input_tokens, 2651);
        assert_eq!(usage.cache_read_tokens, 8011);
        assert_eq!(usage.output_tokens, 39);
        assert_eq!(usage.reasoning_tokens, 21);
        assert_eq!(usage.total_tokens(), 2651 + 8011 + 39);
        assert_eq!(usage.cost, None);
    }

    #[test]
    fn deduplicates_tool_steps_across_active_and_done_or_error() {
        let mut s = StreamState::new(Some("gemini-4-carbon-high".into()));
        let active = r#"{"event":"step_update","step_update":{"step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"notemd search --json foo"}}}}"#;
        let done = r#"{"event":"step_update","step_update":{"step_index":2,"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"notemd search --json foo"},"output":"ok"}}}"#;
        assert_eq!(
            s.parse_line(active),
            Some(Event::ToolUse {
                name: "run_command".into(),
                brief: "notemd search --json foo".into(),
            })
        );
        assert_eq!(s.parse_line(done), None);
        assert_eq!(s.tool_steps(), 1);
    }

    #[test]
    fn machine_result_mode_keeps_only_the_post_tool_response_block() {
        let mut s = StreamState::for_machine_result(Some("gemini-3.8-flash-medium".into()));
        s.accept(r#"{"event":"step_update","step_update":{"step_index":1,"state":"DONE","step_type":"agent_response","text_delta":"Let me search the vault first."}}"#);
        s.accept(r#"{"event":"step_update","step_update":{"step_index":2,"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"notemd search x"}}}}"#);
        s.accept(r#"{"event":"step_update","step_update":{"step_index":3,"state":"ACTIVE","step_type":"agent_response","text_delta":"{\"schema\":"}}"#);
        s.accept(r#"{"event":"step_update","step_update":{"step_index":3,"state":"DONE","step_type":"agent_response","text_delta":"\"next-kickoff/v1\"}"}}"#);
        s.accept(r#"{"event":"result","result":{"conversation_id":"c-2","status":"SUCCESS","response":"Let me search the vault first.\n{\"schema\":\"next-kickoff/v1\"}","num_turns":1,"usage":{"input_tokens":10,"output_tokens":5}}}"#);

        let out = s.result().unwrap();
        assert_eq!(out.result, r#"{"schema":"next-kickoff/v1"}"#);
    }

    #[test]
    fn surfaces_error_status_and_ignores_zero_usage() {
        let mut s = StreamState::new(None);
        let Some(Event::Result(res)) = s.parse_line(
            r#"{"event":"result","result":{"conversation_id":"","status":"ERROR","response":"","error":"authentication required","duration_seconds":0,"num_turns":0,"usage":{"input_tokens":0,"output_tokens":0,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":0}}}"#,
        ) else {
            panic!("expected error result");
        };
        assert!(res.is_error);
        assert_eq!(res.result, "authentication required");
        assert_eq!(res.session_id, None);
        assert_eq!(res.usage, None);
    }
}
