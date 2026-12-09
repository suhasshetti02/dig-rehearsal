import * as THREE from 'three';

// Heights are world metres. These are illustrative strata within the existing 3 m slab.
export const strata = [
  { name:'Topsoil', top:0, bottom:-0.45, color:0x5c4738, pattern:'earth', roughness:0.96 },
  { name:'Compacted soil', top:-0.45, bottom:-1.0, color:0x7d6552, pattern:'compacted', roughness:0.90 },
  { name:'Sandy soil', top:-1.0, bottom:-1.8, color:0xc2a274, pattern:'sand', roughness:0.94 },
  { name:'Clay-rich soil', top:-1.8, bottom:-2.55, color:0x9c6247, pattern:'clay', roughness:0.80 },
  { name:'Gravel / aggregate', top:-2.55, bottom:-3, color:0x878076, pattern:'gravel', roughness:0.95 },
];
export const surfaces = { asphalt:0x3b3f44, concrete:0xbab7ac, curb:0xa39f93, marking:0xe7e4d5 };
export const utilityFinishes = {
  water:{roughness:.34,metalness:.08,pattern:'barrel'},
  sewer:{roughness:.80,metalness:.02,pattern:'sewer'},
  power:{roughness:.44,metalness:.04,pattern:'jacket'},
  fibre:{roughness:.28,metalness:.04,pattern:'conduit'},
};
export function layerAtDepth(depth) {
  return strata.find(s => depth < -s.bottom) ?? strata.at(-1);
}

// Deterministic greyscale material modulation. No image downloads or canvas dependencies.
function noise(x,y) {
  let h=Math.imul(x+1,374761393)+Math.imul(y+1,668265263);
  h=Math.imul(h^(h>>>13),1274126177);
  return ((h^(h>>>16))>>>0)/4294967296;
}
const size=128;
function grain(kind,x,y) {
  const n=noise(x,y), coarse=noise(x>>2,y>>2);
  switch(kind) {
    case 'asphalt': return .68+.22*n+.05*coarse+(n>.97?.10:0);
    case 'concrete': return (x<2||y<2?.56:.90)+.08*n;
    case 'curb': return (x<2||y<2?.58:.89)+.10*n;
    case 'grass': return .78+.13*coarse+.09*n;
    case 'iron': return ((x+y)%22<3 || (x-y+256)%22<3?.92:.47)+.06*n;
    case 'drain': return y>14&&y<114&&x%22<12?.08:.76+.16*n;
    case 'earth': return .62+.22*coarse+.14*n;
    case 'compacted': return .70+.12*coarse+.09*n+.05*Math.sin(y*Math.PI/12);
    case 'clay': return .76+.10*Math.sin((y+3*Math.sin(x*Math.PI/64))*Math.PI/16)+.10*n;
    case 'sand': return .82+.15*n+.03*Math.cos(y*Math.PI/16);
    case 'gravel': return .46+.40*coarse+.14*n;
    case 'barrel': return (x<3?.65:.92)+.05*n;
    case 'sewer': return (x<4?.56:.84)+.10*coarse+.06*n;
    case 'jacket': return (y>23&&y<29?.62:.95)+.03*n;
    case 'conduit': return (y>25&&y<29?1.0:.88)+.02*n;
    case 'facade': {
      const window=x>20&&x<108&&y>24&&y<92;
      if(window){
        if(y>88) return .28; // recessed lintel shadow
        if(y<28) return .80; // sill highlight
        return x<25||x>103||Math.abs(x-64)<2||Math.abs(y-58)<2?.30:.46+.12*y/size;
      }
      if(y<8) return .64; // floor band course
      return (y%32<2?.82:.93)+.04*n;
    }
    default: throw new Error('Unknown material pattern '+kind);
  }
}

export function createSurfaceLibrary() {
  const textures=new Map();
  return {
    texture(kind) {
      if(!textures.has(kind)) {
        const pixels=new Uint8Array(size*size*4);
        for(let y=0;y<size;y++) for(let x=0;x<size;x++){
          const i=(y*size+x)*4, v=Math.round(255*Math.min(1,grain(kind,x,y)));
          pixels[i]=pixels[i+1]=pixels[i+2]=v;pixels[i+3]=255;
        }
        const t=new THREE.DataTexture(pixels,size,size);
        t.name=kind;t.wrapS=t.wrapT=THREE.RepeatWrapping;
        t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
        t.generateMipmaps=true;t.needsUpdate=true;textures.set(kind,t);
      }
      return textures.get(kind);
    },
    material(kind,parameters={}) {
      return new THREE.MeshStandardMaterial({map:this.texture(kind),...parameters});
    },
    dispose(){for(const t of textures.values())t.dispose();textures.clear();}
  };
}

// Project UVs in metres on each planar face, including narrow curb ends.
export function tiled(geometry,periodX=1,periodY=periodX) {
  const {position,normal,uv}=geometry.attributes;
  for(let i=0;i<position.count;i++){
    const top=Math.abs(normal.getY(i))>.9, end=Math.abs(normal.getX(i))>.9;
    uv.setXY(i,(end?position.getZ(i):position.getX(i))/periodX,
      (top?position.getZ(i):position.getY(i))/periodY);
  }
  return geometry;
}

export function disposeMeshes(group) {
  const geometries=new Set(), materials=new Set(), labels=new Set();
  group.traverse(o=>{
    if(o.geometry && !o.isSprite)geometries.add(o.geometry);
    const list=Array.isArray(o.material)?o.material:o.material?[o.material]:[];
    for(const m of list){
      materials.add(m);
      if(m?.map?.isCanvasTexture)labels.add(m.map);
    }
  });
  for(const resource of [...geometries,...materials,...labels])resource.dispose();
  group.clear();group.removeFromParent();
}
