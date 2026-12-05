import { fail } from '../api/errors';
export const MAX_INPUT = 384 * 1024;
export const MAX_OUTPUT = 2 * 1024 * 1024;
export function validateWave(b: Buffer, output = false) {
  const invalid = () => fail(output ? 503 : 400, output ? 'CONTENT_UNAVAILABLE' : 'INVALID_REQUEST','Invalid audio.');
  if (!Buffer.isBuffer(b)) invalid();
  if (b.length > (output ? MAX_OUTPUT : MAX_INPUT)) fail(output ? 503 : 413,output ? 'CONTENT_UNAVAILABLE' : 'INVALID_REQUEST','Audio exceeds limit.');
  const tag = (i:number) => b.toString('latin1',i,i+4);
  if (b.length < 44 || tag(0)!=='RIFF' || tag(8)!=='WAVE' || b.readUInt32LE(4)!==b.length-8) invalid();
  let fmt=false, data=false;
  for(let i=12;i<b.length;) {
    if(i+8>b.length) invalid();
    const name=tag(i), n=b.readUInt32LE(i+4), p=i+8;
    i=p+n+(n%2);
    if(i>b.length) invalid();
    if(name==='fmt ') {
      if(fmt || (n!==16 && !(n===18 && b.readUInt16LE(p+16)===0))) invalid();
      fmt=true;
      const rate=output ? 22050 : 16000;
      if(b.readUInt16LE(p)!==1 || b.readUInt16LE(p+2)!==1 || b.readUInt32LE(p+4)!==rate ||
        b.readUInt32LE(p+8)!==2*rate || b.readUInt16LE(p+12)!==2 || b.readUInt16LE(p+14)!==16)
        fail(output?503:415,output?'CONTENT_UNAVAILABLE':'INVALID_REQUEST','Unsupported audio format.');
    } else if(name==='data') {
      if(!fmt || data || !n || n%2) invalid();
      if(!output && n>320000) fail(413,'INVALID_REQUEST','Recording exceeds ten seconds.');
      data=true;
    } else if(name==='LIST' || name==='JUNK' || name==='fact') { /* bounded metadata */ }
    else invalid();
  }
  if(!data) invalid();
}
