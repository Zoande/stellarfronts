import { buildModel, meshBuffers, type ModelRequest } from "./ModelWork";

self.onmessage=(event:MessageEvent<ModelRequest>)=>{
  const result=buildModel(event.data);
  self.postMessage(result,{transfer:meshBuffers(result)});
};
