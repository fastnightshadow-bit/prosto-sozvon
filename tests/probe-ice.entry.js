import {iceConfiguration} from '../src/audio.js';
export async function probe(config) {
  const options=await iceConfiguration(config);
  const pc=new RTCPeerConnection({...options,iceTransportPolicy:'relay'});
  const errors=[];const candidates=[];
  try {
    pc.createDataChannel('probe');
    pc.onicecandidateerror=e=>errors.push({code:e.errorCode,text:e.errorText,url:e.url});
    const result=new Promise(resolve=>{
      pc.onicecandidate=event=>{
        if(event.candidate){candidates.push(event.candidate.type);if(event.candidate.type==='relay')resolve({relay:true,candidates,errors});}
      };
      setTimeout(()=>resolve({relay:false,candidates,errors}),20000);
    });
    await pc.setLocalDescription(await pc.createOffer());
    return await result;
  } finally {pc.close();}
}
