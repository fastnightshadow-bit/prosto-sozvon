// This module is copied beside app.js and loaded by AudioWorklet.addModule().
export class PcmPlaybackBuffer {
  constructor(capacity=19200,target=3840){this.data=new Float32Array(capacity);this.capacity=capacity;this.target=target;this.length=0;this.head=0;this.started=false;}
  push(samples){
    if(samples.length>this.capacity)samples=samples.subarray(samples.length-this.capacity);
    const excess=Math.max(0,this.length+samples.length-this.capacity);
    this.head=(this.head+excess)%this.capacity;this.length-=excess;
    for(let i=0;i<samples.length;i++)this.data[(this.head+this.length+i)%this.capacity]=samples[i];
    this.length+=samples.length;
  }
  fill(output){
    output.fill(0);
    if(!this.started){if(this.length<this.target)return;this.started=true;}
    const count=Math.min(output.length,this.length);
    for(let i=0;i<count;i++)output[i]=this.data[(this.head+i)%this.capacity];
    this.head=(this.head+count)%this.capacity;this.length-=count;
    if(count<output.length)this.started=false;
  }
  read(length){const output=new Float32Array(length);this.fill(output);return output;}
  clear(){this.length=0;this.head=0;this.started=false;}
}

if(typeof AudioWorkletProcessor!=='undefined'){
  class RelayCaptureProcessor extends AudioWorkletProcessor {
    constructor(){super();this.samples=new Float32Array(960);this.offset=0;this.frames=0;this.alive=true;this.port.onmessage=e=>{if(e.data.type==='close')this.alive=false;};}
    process(inputs){
      if(!this.alive)return false;
      const channels=inputs[0];if(!channels?.length)return true;
      for(let i=0;i<channels[0].length;i++){
        let value=0;for(const channel of channels)value+=channel[i];
        this.samples[this.offset++]=value/channels.length;
        if(this.offset===960){
          this.port.postMessage({samples:this.samples,timestamp:this.frames*20000,capturedAt:currentTime},[this.samples.buffer]);
          this.frames++;this.samples=new Float32Array(960);this.offset=0;
        }
      }
      return true;
    }
  }
  class RelayPlaybackProcessor extends AudioWorkletProcessor {
    constructor(){
      super();this.queue=new PcmPlaybackBuffer();this.alive=true;
      this.port.onmessage=e=>{const data=e.data;if(data.type==='close'){this.alive=false;this.queue.clear();}else if(data.type==='clear')this.queue.clear();else if(data.samples instanceof Float32Array)this.queue.push(data.samples);};
    }
    process(inputs,outputs){if(!this.alive)return false;const output=outputs[0]?.[0];if(output)this.queue.fill(output);return true;}
  }
  registerProcessor('sozvon-relay-capture',RelayCaptureProcessor);
  registerProcessor('sozvon-relay-playback',RelayPlaybackProcessor);
}
