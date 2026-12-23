import { readFileSync, writeFileSync } from 'node:fs'

const panelStyle = readFileSync(new URL('../lib/panel-style.js', import.meta.url), 'utf8')
  .replace('export const PANEL_CSS', 'const PANEL_CSS')
const panel = readFileSync(new URL('../lib/panel.js', import.meta.url), 'utf8')
  .replace("import { PANEL_CSS } from './panel-style.js'", '')
  .replace('export function mountPanel', 'function mountPanel')

const client = `window.__ModuleLoader__.load({id:'dsh-tgbot',factory(require){
const React=require('react');
${panelStyle}
${panel}
const schema={parse(value){if(typeof value!=='string')throw new Error('Expected JSON string');return value}};
const codec={mode:'strict',typeSymbol:'dsh-tgbot#JSON',schema,create:()=>schema};
const descriptor={id:'dsh-tgbot#tgBot/invoke',service:'tgBot',namespace:'tgBot',method:'invoke',invocation:{kind:'direct'},parameters:[{name:'payload',wire:'payload',source:'json',codec}],result:codec};
function Page(props){const ref=React.useRef(null);React.useEffect(()=>mountPanel(ref.current,props.call,props.back),[props.call,props.back]);return React.createElement('div',{ref,style:{height:'100%',minHeight:0,flex:1}})}
return {inject:['slots','remote','layout'],apply(ctx){
const mount=ctx.remote.$mount({package:'dsh-tgbot',descriptors:[descriptor]});
const call=async(action,data={})=>{await mount;const response=await ctx.get('remote.tgBot').invoke(JSON.stringify({...data,action}));if(!response.ok)throw new Error(response.error?.message||'DSH connection failed');const result=JSON.parse(response.value);if(!result.ok)throw new Error(result.error);return result.result};
const back=()=>ctx.get('layout')?.selectPanel(null);
ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:'dsh-tgbot',order:4,label:()=> 'Telegram 机器人'},()=>React.createElement('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},React.createElement('path',{d:'m22 2-7 20-4-9-9-4Z'}),React.createElement('path',{d:'M22 2 11 13'}))));
ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:'dsh-tgbot',inject:()=>({call,back})},Page));
}};
}});\n`

writeFileSync(new URL('../lib/client.js', import.meta.url), client, 'utf8')
console.log('Built DSHU client panel -> lib/client.js')
