import type { Pipelines } from "./Pipelines";

/** The gas and obscuration maps are static in galaxy space. Generate them
 * on the GPU once, lazily on the first frame that needs them. Mips suppress
 * scintillation at grazing angles. No asset fetch or CPU readback. */
export class DiskLight {
  readonly texture:GPUTexture;
  readonly group:GPUBindGroup;
  horizon?:GPUTexture;
  private x?:number;
  private z?:number;
  constructor(p:Pipelines,encoder:GPUCommandEncoder,global:GPUBindGroup) {
    const {device}=p;
    const texture=this.texture=device.createTexture({
      label:"Spiral disk emission and dust",format:"rgba8unorm",
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING,
      size:[1728,1152],mipLevelCount:5,
    });
    const input=(resource:GPUTextureView)=>device.createBindGroup({
      layout:p.filter,entries:[{binding:0,resource},{binding:1,resource:p.trilinear}],
    });
    this.group=input(texture.createView());
    let last:GPUTextureView|undefined;
    for(let i=0;i<texture.mipLevelCount;i++){
      const view=texture.createView({baseMipLevel:i,mipLevelCount:1});
      const pass=encoder.beginRenderPass({
        label:"Spiral disk level "+i,
        colorAttachments:[{view,loadOp:"clear",storeOp:"store",clearValue:[0,0,0,0]}],
      });
      pass.setPipeline(last?p.diskMip:p.paintDisk);
      pass.setBindGroup(0,global);
      if(last)pass.setBindGroup(1,input(last));
      pass.draw(3);
      pass.end();
      last=view;
    }
  }

  matches(x:number,z:number):boolean {
    return this.x===x && this.z===z;
  }

  /** Integrate the disk once from a new system. Changing heading, altitude,
   * exposure, the core setting or the lens can then reuse this panorama. */
  paintHorizon(p:Pipelines,encoder:GPUCommandEncoder,global:GPUBindGroup,x:number,z:number):void {
    this.x=x;
    this.z=z;
    this.horizon??=p.device.createTexture({
      label:"Local spiral arm panorama",format:"rgba8unorm",
      usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING,
      size:[1280,112],
    });
    const pass=encoder.beginRenderPass({
      label:"Sight lines from the system",
      colorAttachments:[{view:this.horizon.createView(),loadOp:"clear",storeOp:"store",clearValue:[0,0,0,0]}],
    });
    pass.setPipeline(p.paintHorizon);
    pass.setBindGroup(0,global);
    pass.setBindGroup(1,this.group);
    pass.draw(3);
    pass.end();
  }
}
