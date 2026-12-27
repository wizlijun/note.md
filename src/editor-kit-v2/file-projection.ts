import {Fragment,Mark,Slice,type Node} from 'prosemirror-model'
import {EditorState,type Transaction} from 'prosemirror-state'
import {Step,ReplaceStep,ReplaceAroundStep,AddMarkStep,RemoveMarkStep,AddNodeMarkStep,RemoveNodeMarkStep,AttrStep} from 'prosemirror-transform'
import type {SourceSession} from '@moraya/core'
import type {FileBinding,FileFailure,FileState} from './file-contract'
import {BLOCK_ID_ATTR} from './identity'
import {checkedBindings,projectBindings,validateBindings} from './file-bindings'

const memo=new WeakMap<Node,Node>()
export function neutralize(node:Node):Node {
 const known=memo.get(node);if(known)return known
 const nodes:Node[]=[];let changed=false
 node.forEach(child=>{const n=neutralize(child);nodes.push(n);changed ||= n!==child})
 const tagged=Object.hasOwn(node.type.spec.attrs??{},BLOCK_ID_ATTR)&&node.attrs[BLOCK_ID_ATTR]!==null
 const result=tagged?node.type.create({...node.attrs,[BLOCK_ID_ATTR]:null},Fragment.fromArray(nodes),node.marks)
  :changed?node.copy(Fragment.fromArray(nodes)):node
 memo.set(node,result);return result
}
export function assertProjection(business:Node,session:SourceSession):void {
 if(business.type.schema!==session.doc.type.schema||!neutralize(business).eq(session.doc))throw Error('invalid-file-projection')
}
function fail():never {throw Error('invalid-file-projection')}
function cleanSlice(slice:Slice,allowed:ReadonlySet<string>):Slice {
 const nodes:Node[]=[]
 const check=(node:Node)=>{
  if(Object.hasOwn(node.type.spec.attrs??{},BLOCK_ID_ATTR)){
   const id=node.attrs[BLOCK_ID_ATTR]
   if(id!==null&&(typeof id!=='string'||!allowed.has(id)))fail()
  }
  node.forEach(check)
 }
 slice.content.forEach(node=>{check(node);nodes.push(neutralize(node))})
 return new Slice(Fragment.fromArray(nodes),slice.openStart,slice.openEnd)
}
/** Exact prototypes preserve every original range and slice open depth. */
function projectStandardStep(step:Step,allowed:ReadonlySet<string>):Step {
 const proto=Object.getPrototypeOf(step)
 if(proto===ReplaceStep.prototype){const s=step as ReplaceStep;return new ReplaceStep(s.from,s.to,cleanSlice(s.slice,allowed),(s as ReplaceStep&{structure:boolean}).structure)}
 if(proto===ReplaceAroundStep.prototype){const s=step as ReplaceAroundStep;return new ReplaceAroundStep(s.from,s.to,s.gapFrom,s.gapTo,cleanSlice(s.slice,allowed),s.insert,(s as ReplaceAroundStep&{structure:boolean}).structure)}
 if(proto===AddMarkStep.prototype){const s=step as AddMarkStep;return new AddMarkStep(s.from,s.to,s.mark)}
 if(proto===RemoveMarkStep.prototype){const s=step as RemoveMarkStep;return new RemoveMarkStep(s.from,s.to,s.mark)}
 if(proto===AddNodeMarkStep.prototype){const s=step as AddNodeMarkStep;return new AddNodeMarkStep(s.pos,s.mark)}
 if(proto===RemoveNodeMarkStep.prototype){const s=step as RemoveNodeMarkStep;return new RemoveNodeMarkStep(s.pos,s.mark)}
 if(proto===AttrStep.prototype){const s=step as AttrStep;return new AttrStep(s.pos,s.attr,s.value)}
 return fail()
}
/** Given the previous invariant, standard local steps can only affect these
 * subtrees. Memoization avoids recursively visiting untouched business nodes. */
function sameLocal(business:Node,canonical:Node,step:Step,after:boolean):boolean {
 if(!business.sameMarkup(canonical)||business.content.size!==canonical.content.size)return false
 const proto=Object.getPrototypeOf(step)
 if(proto===AttrStep.prototype||proto===AddNodeMarkStep.prototype||proto===RemoveNodeMarkStep.prototype){
  const pos=(step as AttrStep).pos,a=business.nodeAt(pos),b=canonical.nodeAt(pos)
  return !!a&&!!b&&neutralize(a).eq(b)
 }
 if(proto===ReplaceStep.prototype){
  const s=step as ReplaceStep,from=s.from,to=after?s.from+s.slice.size:s.to
  const a=business.resolve(from),b=business.resolve(to)
  if(a.sameParent(b)&&a.parent.inlineContent&&!s.slice.openStart&&!s.slice.openEnd)
   return neutralize(a.parent).eq(canonical.resolve(from).parent)
 }
 if(proto===AddMarkStep.prototype||proto===RemoveMarkStep.prototype){
  const s=step as AddMarkStep,a=business.resolve(s.from),b=business.resolve(s.to)
  if(a.sameParent(b))return neutralize(a.parent).eq(canonical.resolve(s.from).parent)
  for(let i=a.index(0);i<=Math.min(b.index(0),business.childCount-1);i++)if(!neutralize(business.child(i)).eq(canonical.child(i)))return false
  return true
 }
 return neutralize(business).eq(canonical)
}
function compareDeep(a:unknown,b:unknown):boolean {
 if(a===b)return true
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
 if(Array.isArray(a)){
  if(!Array.isArray(b)||a.length!==b.length)return false
  for(let i=0;i<a.length;i++)if(!compareDeep(a[i],b[i]))return false
  return true
 }
 if(Array.isArray(b))return false
 const ka=Object.keys(a as Record<string,unknown>),kb=Object.keys(b as Record<string,unknown>)
 if(ka.length!==kb.length)return false
 for(const k of ka)if(!Object.hasOwn(b,k)||!compareDeep((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]))return false
 return true
}
function sameMarkupIgnoringBlockId(business:Node,canonical:Node):boolean {
 if(business.type!==canonical.type||!Mark.sameSet(business.marks,canonical.marks))return false
 if(business.attrs===canonical.attrs)return true
 const a=business.attrs as Record<string,unknown>,b=canonical.attrs as Record<string,unknown>
 const ka=Object.keys(a),kb=Object.keys(b)
 if(ka.length!==kb.length)return false
 for(const k of ka){
  if(k===BLOCK_ID_ATTR)continue
  if(!Object.hasOwn(b,k)||!compareDeep(a[k],b[k]))return false
 }
 return true
}
/**
 * Lockstep validation + pending AttrStep collection for one subtree.
 * Replaces the O(N^2) `projectBindings + target.nodeAt(pos)` pattern with an
 * O(subtree) direct tree walk while keeping identical validation semantics.
 */
function walkLockstep(
 business:Node,
 canonical:Node,
 pos:number,
 topLevelOwnerId:string|null,
 isTopLevel:boolean,
 pending:{pos:number;value:unknown}[],
):void {
 if(!sameMarkupIgnoringBlockId(business,canonical))fail()
 const hasBlockAttr=Object.hasOwn(business.type.spec.attrs??{},BLOCK_ID_ATTR)
 if(isTopLevel&&topLevelOwnerId!==null&&!hasBlockAttr)fail()
 if(hasBlockAttr){
  const expected=isTopLevel?topLevelOwnerId:null
  if(business.attrs[BLOCK_ID_ATTR]!==expected)pending.push({pos,value:expected})
 }
 if(business.isText){
  if(!canonical.isText||business.text!==canonical.text)fail()
  return
 }
 if(business.isLeaf){
  if(!canonical.isLeaf)fail()
  return
 }
 if(business.childCount!==canonical.childCount||business.content.size!==canonical.content.size)fail()
 let childPos=pos+1
 for(let i=0;i<business.childCount;i++){
  const bc=business.child(i),cc=canonical.child(i)
  walkLockstep(bc,cc,childPos,null,false,pending)
  childPos+=bc.nodeSize
 }
}

export type ProjectionBaseHint = Pick<FileState,'session'|'bindings'>

export function createFileProjection(){
 type Grant={tr:Transaction;before:Node;after:Node;value:unknown;pos:number}
 type Verified={session:SourceSession;bindings:readonly FileBinding[];owners:(number|null)[]}
 const grants=new WeakMap<Step,Grant>()
 const verifiedDocs=new WeakMap<Node,Verified>()

 function markVerified(doc:Node,session:SourceSession,bindings:readonly FileBinding[],owners?:(number|null)[]):void {
  verifiedDocs.set(doc,{session,bindings,owners:owners??checkedBindings(session,bindings)})
 }
 function isVerified(doc:Node,session:SourceSession,bindings:readonly FileBinding[]):boolean {
  const v=verifiedDocs.get(doc)
  return !!v&&v.session===session&&v.bindings===bindings
 }

 return {
  markVerified,
  isVerified,
  project(base:ProjectionBaseHint,tr:Transaction):{ok:true;transaction:Transaction}|FileFailure {
   try{
    if(tr.steps.length!==tr.docs.length)fail()
    const knownBefore=verifiedDocs.get(tr.before)
    const beforeTrusted=!!knownBefore&&knownBefore.session===base.session&&knownBefore.bindings===base.bindings
    if(!beforeTrusted){
     if(!validateBindings(base.session,base.bindings).ok)fail()
     assertProjection(tr.before,base.session)
     if(!tr.before.eq(projectBindings(base.session,base.bindings)))fail()
    }
    const replay=EditorState.create({doc:base.session.doc}).tr
    let allowed:Set<string>|null=null
    const getAllowed=()=>allowed??(allowed=new Set(base.bindings.map(row=>row.id)))
    let identityOnly=false
    for(let i=0;i<tr.steps.length;i++){
     const step=tr.steps[i],before=tr.docs[i],after=tr.docs[i+1]??tr.doc,grant=grants.get(step)
     // Check prototype before invoking an untrusted Step implementation.
     if(Object.getPrototypeOf(step)===AttrStep.prototype&&(step as AttrStep).attr===BLOCK_ID_ATTR
      &&Object.hasOwn(before.nodeAt((step as AttrStep).pos)?.type.spec.attrs??{},BLOCK_ID_ATTR)){
      const s=step as AttrStep
      if(!grant||grant.tr!==tr||grant.before!==before||grant.after!==after||grant.pos!==s.pos||grant.value!==s.value)fail()
      if(!s.apply(before).doc?.eq(after)||!sameLocal(before,replay.doc,step,false)||!sameLocal(after,replay.doc,step,true))fail()
      if(typeof s.value==='string')getAllowed().add(s.value)
      continue
     }
     const projected=projectStandardStep(step,getAllowed())
     if(!step.apply(before).doc?.eq(after)||!sameLocal(before,replay.doc,step,false))fail()
     const result=replay.maybeStep(projected);if(result.failed||!sameLocal(after,replay.doc,step,true))fail()
     if(!before.eq(after)&&sameLocal(before,replay.doc,step,false))identityOnly=true
    }
    if(tr.steps.length===0){
     if(!beforeTrusted&&!neutralize(tr.doc).eq(replay.doc))fail()
    }else if(tr.doc.childCount!==replay.doc.childCount||tr.doc.content.size!==replay.doc.content.size){
     fail()
    }
    if(identityOnly&&replay.doc.eq(base.session.doc))fail()
    return {ok:true,transaction:replay}
   }catch{return {ok:false,reason:'invalid-file-projection'}}
  },
  appendBindings(tr:Transaction,session:SourceSession,rows:readonly FileBinding[],baseHint?:ProjectionBaseHint):{ok:true}|FileFailure {
   try{
    if(tr.doc.type.schema!==session.doc.type.schema)fail()
    if(tr.doc.childCount!==session.doc.childCount||tr.doc.content.size!==session.doc.content.size)fail()
    const knownBefore=baseHint?verifiedDocs.get(tr.before):undefined
    const canShortcutUntouched=!!knownBefore&&!!baseHint
     &&knownBefore.session===baseHint.session&&knownBefore.bindings===baseHint.bindings
     &&tr.before.childCount===tr.doc.childCount

    // Fast path: when roots & bindings are structurally unchanged and tr.before is verified,
    // reuse verified ownership array without re-scanning all roots/gaps.
    const sameOwnership=canShortcutUntouched&&rows===baseHint!.bindings
     &&session.roots.length===baseHint!.session.roots.length
     &&session.doc.childCount===baseHint!.session.doc.childCount
     &&session.gaps.length===baseHint!.session.gaps.length
    const owners=sameOwnership?knownBefore!.owners:checkedBindings(session,rows)
    if(owners.length!==tr.doc.childCount)fail()

    const pending:{pos:number;value:unknown}[]=[]
    let pos=0
    for(let i=0;i<tr.doc.childCount;i++){
     const bc=tr.doc.child(i),cc=session.doc.child(i)
     const owner=owners[i]
     const expectedId=owner===null?null:rows[owner].id
     // O(1) skip for untouched top-level blocks whose Node ref and owner ID did not change.
     if(canShortcutUntouched&&bc===tr.before.child(i)&&cc===baseHint!.session.doc.child(i)){
      const prevOwner=knownBefore!.owners[i]
      const prevId=prevOwner===null?null:baseHint!.bindings[prevOwner].id
      if(prevId===expectedId){
       pos+=bc.nodeSize
       continue
      }
     }
     walkLockstep(bc,cc,pos,expectedId,true,pending)
     pos+=bc.nodeSize
    }
    // All validation precedes mutation; callers must discard a failed candidate.
    for(const {pos:stepPos,value} of pending){
     const before=tr.doc,step=new AttrStep(stepPos,BLOCK_ID_ATTR,value)
     tr.step(step)
     grants.set(step,{tr,before,after:tr.doc,value,pos:stepPos})
    }
    markVerified(tr.doc,session,rows,owners)
    return {ok:true}
   }catch{return {ok:false,reason:'invalid-file-projection'}}
  },
 }
}
