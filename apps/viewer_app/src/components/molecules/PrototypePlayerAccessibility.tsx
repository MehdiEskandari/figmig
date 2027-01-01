import {Fragment} from 'react';
import type {PlayerAccessibilityOption,PlayerSemanticNode,PlayerUiProps} from '../../features/prototype-player/types';
import {PlayerActionButton,PlayerActionLink,usePlayerCommandGesture} from '../atoms/PlayerActionButton';
import {PlayerUiButton} from '../atoms/PlayerUiButton';
import {PlayerIcon} from '../atoms/PlayerIcon';

const options:readonly {option:PlayerAccessibilityOption;id:string;label:string;description:string}[]=[
  {option:'screenReaders',id:'screen-readers',label:'Adapt content for screen readers',description:'Provide text and structure for assistive technologies in Figmig prototypes.'},
  {option:'underlineLinks',id:'underline-links',label:'Underline links in UI',description:'Distinguish links with an underline in panels and dialogs. Design content won’t change.'},
  {option:'simplifyActionsFocus',id:'simplify-actions',label:'Simplify focus navigation in Actions menu',description:'Focus follows default tab stops. (Recommended for screen readers.)'},
  {option:'enhancedContrast',id:'enhanced-contrast',label:'Enhanced contrast mode',description:'Contrast between text and controls and their backgrounds will be increased.'},
  {option:'ignoreTextFieldShortcuts',id:'ignore-shortcuts',label:'Ignore Figmig shortcuts in text fields',description:'Using special characters in text fields will not trigger Figmig shortcuts.'},
  {option:'rotateLayersShortcut',id:'rotate-layers',label:'Rotate layers with a keyboard shortcut',description:'⌘⌥↑ and ⌘⌥↓ will rotate layers instead of moving them forward and back.'},
  {option:'autoFollowSpotlight',id:'auto-follow',label:'Automatically follow a spotlight',description:"When a collaborator spotlights themselves, you'll automatically follow them on your screen."},
];

export function PrototypePlayerAccessibilitySwitch({definition,props}:{readonly definition:typeof options[number];readonly props:PlayerUiProps}){
  const {snapshot:s,actions,pending}=props,{option,id,label,description}=definition;
  const command={kind:'set-accessibility' as const,option,enabled:!s.accessibility.settings[option]};
  const disabled=pending||!s.context.available,gesture=usePlayerCommandGesture(actions,command,s.version,disabled);
  const identifier=`prototype-accessibility-${id}`,descriptionId=`${identifier}-description`;
  const pointer=(event:{button:number})=>{if(event.button===0)gesture.begin();};
  return <div className={`prototype-playback-accessibility-row${option==='autoFollowSpotlight'?' prototype-playback-accessibility-row--spotlight':''}`}>
    <span className="prototype-playback-accessibility-switch">
      <input id={identifier} type="checkbox" data-prototype-playback-accessibility-option={option} aria-describedby={descriptionId}
        checked={s.accessibility.settings[option]} disabled={disabled} onPointerDown={pointer} onPointerCancel={gesture.cancel}
        onChange={event=>{event.stopPropagation();void gesture.run((event.nativeEvent as MouseEvent).detail>0);}}/>
      <span className="prototype-playback-accessibility-switch-visual" aria-hidden="true"/>
    </span><span className="prototype-playback-accessibility-copy">
      <label className="prototype-playback-accessibility-label" htmlFor={identifier} data-prototype-playback-accessibility-option={option} onPointerDown={pointer} onPointerCancel={gesture.cancel}>{label}</label>
      <p className="prototype-playback-accessibility-description" id={descriptionId}>{description}</p>
    </span>
  </div>;
}

export function PrototypePlayerAccessibility(props:PlayerUiProps){
  const {snapshot:s,ui,actions}=props;
  return <>
    <div className="prototype-playback-accessibility-dialog" id="prototype-playback-accessibility-dialog" role="dialog" aria-modal="true" aria-labelledby="prototype-playback-accessibility-title" tabIndex={-1} hidden={!ui.accessibilityOpen}>
      <div className="prototype-playback-accessibility-backdrop" data-prototype-playback-accessibility-close="true"
        onClick={event=>{event.stopPropagation();actions.changeUi({kind:'accessibility-dialog',open:false},s.version);}}/>
      <section className="prototype-playback-accessibility-card"><header className="prototype-playback-accessibility-header"><h2 id="prototype-playback-accessibility-title">Accessibility settings</h2></header>
        <div className="prototype-playback-accessibility-body">{options.map(definition=><PrototypePlayerAccessibilitySwitch key={definition.option} definition={definition} props={props}/>)}</div>
        <PlayerUiButton className="prototype-playback-accessibility-close" aria-label="Close" data-prototype-playback-accessibility-close="true" actions={actions} version={s.version} command={{kind:'accessibility-dialog',open:false}}><PlayerIcon name="a11y-close"/></PlayerUiButton>
      </section>
    </div><p className="prototype-playback-screenreader-status" id="prototype-playback-screenreader-status" tabIndex={-1} hidden={s.accessibility.enabled}>{s.accessibility.statusText}</p>
  </>;
}

export function PrototypePlayerSemanticEntry({entry,root=false,props}:{readonly entry:PlayerSemanticNode;readonly root?:boolean;readonly props:PlayerUiProps}){
  if(entry.kind==='text')return <>{entry.text}</>;
  const children=entry.children.map(child=><PrototypePlayerSemanticEntry key={child.key} entry={child} props={props}/>);
  if(entry.kind==='article')return <article className="prototype-playback-accessibility-article" data-prototype-playback-semantic-node-id={entry.nodeId}
    data-prototype-playback-semantic-frame-id={root?entry.nodeId:undefined} aria-label={entry.name} tabIndex={root?0:undefined}>{children}</article>;
  if(entry.kind==='paragraph')return <p className="prototype-playback-accessibility-paragraph" data-prototype-playback-semantic-node-id={entry.nodeId}>{entry.text||children}</p>;
  if(entry.kind==='image')return <span className="prototype-playback-accessibility-image" data-prototype-playback-semantic-node-id={entry.nodeId} role="img" aria-label={entry.name}/>;
  const command={kind:'activate-semantic' as const,entryKey:entry.key,semanticKey:props.snapshot.accessibility.semanticKey};
  const content=children.length?children:entry.name;
  const common={className:'prototype-playback-accessibility-control','data-prototype-playback-semantic-key':entry.key,
    'data-prototype-playback-semantic-kind':entry.kind,'data-prototype-playback-semantic-node-id':entry.nodeId,'aria-label':children.length?entry.name:undefined,
    actions:props.actions,version:props.snapshot.version,command,disabled:props.pending||!props.snapshot.context.available};
  if(entry.role==='link'&&!entry.href.startsWith('#prototype-'))return <PlayerActionLink {...common} href={entry.href||'#'} target={entry.openInNewTab?'_blank':undefined} rel={entry.openInNewTab?'noopener':undefined}>{content}</PlayerActionLink>;
  return <PlayerActionButton {...common} role={entry.role==='link'?'link':undefined}>{content}</PlayerActionButton>;
}

export function PrototypePlayerSemanticTree(props:PlayerUiProps){
  const {accessibility:a}=props.snapshot,roles:string[]=[];
  const visit=(entry:PlayerSemanticNode)=>{if(entry.kind!=='text')roles.push(entry.role);entry.children.forEach(visit);};
  if(a.enabled&&a.tree)visit(a.tree);
  return <main className="prototype-playback-accessibility-tree" id="prototype-playback-accessibility-tree" aria-label="Prototype content" tabIndex={-1} hidden={!a.enabled}
    data-prototype-playback-semantic-signature={a.enabled?a.semanticKey:''} data-prototype-playback-semantic-count={roles.length}
    data-prototype-playback-semantic-roles={roles.join(',')} data-prototype-playback-semantic-frame-id={a.enabled?a.tree?.nodeId||'':''}>
    {a.enabled&&a.tree?<Fragment><PrototypePlayerSemanticEntry entry={a.tree} root props={props}/></Fragment>:null}
  </main>;
}
