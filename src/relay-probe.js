import {iceConfiguration} from './audio.js';
import {hasTurn} from '../shared/ice-servers.js';

// Allocates a relay candidate without opening the microphone or contacting a peer.
// This proves TURN allocation, not end-to-end audio delivery.
export async function probeRelay(config,{signal,timeout=15000,fetchFn,createConnection=options=>new RTCPeerConnection(options)}={}) {
  const started=performance.now();let configurationStatus;
  const result=(ok,code,errors=[])=>({ok,code,ms:Math.round(performance.now()-started),errors});
  let rtc;
  try {rtc=await iceConfiguration(config,{signal,fetchFn,onStatus:s=>configurationStatus=s});}
  catch {return result(false,signal?.aborted?'CANCELLED':'CONFIG_UNAVAILABLE');}
  if(signal?.aborted)return result(false,'CANCELLED');
  if(!hasTurn(rtc.iceServers))return result(false,configurationStatus?.code || 'NOT_CONFIGURED');
  return new Promise(resolve=>{
    let pc,timer,settled=false;const errors=[];
    const finish=(ok,code)=>{
      if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
      if(pc){pc.onicecandidate=pc.onicecandidateerror=null;pc.close();}
      resolve(result(ok,code,errors));
    };
    const cancel=()=>finish(false,'CANCELLED');
    signal?.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>finish(false,'RELAY_TIMEOUT'),timeout);
    try {
      pc=createConnection({...rtc,iceTransportPolicy:'relay'});
      pc.onicecandidateerror=event=>{if(errors.length<8 && Number.isInteger(event.errorCode))errors.push({code:event.errorCode});};
      pc.onicecandidate=event=>{
        if(event.candidate?.type==='relay')finish(true,'RELAY_ALLOCATED');
        else if(!event.candidate)finish(false,'RELAY_UNAVAILABLE');
      };
      pc.createDataChannel('relay-check');
      Promise.resolve(pc.createOffer()).then(offer=>{if(!settled)return pc.setLocalDescription(offer);}).catch(()=>finish(false,'RELAY_UNAVAILABLE'));
    }catch{finish(false,'RELAY_UNAVAILABLE');}
  });
}
