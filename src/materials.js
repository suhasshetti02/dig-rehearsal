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
  const n=noise(x,y), coarse=noise(x>>2,y>>2), med=noise(x>>1,y>>1);
  switch(kind) {
    case 'asphalt': return .64+.20*n+.08*coarse+(n>.96?.12:0)-(med<.08?.08:0);
    case 'concrete': {
      const joint=(x<2||y<2||x===64||y===64);
      return (joint?.52:.90)+.06*n+.03*coarse;
    }
    case 'curb': return (x<2||y<2?.54:.89)+.08*n+.04*coarse;
    case 'grass': return .74+.14*coarse+.09*n+.04*Math.sin(x*0.2)*Math.cos(y*0.2);
    case 'iron': return ((x+y)%22<3 || (x-y+256)%22<3?.92:.46)+.06*n;
    case 'drain': return y>14&&y<114&&x%22<12?.08:.76+.16*n;
    case 'earth': return .58+.22*coarse+.14*n;
    case 'compacted': return .66+.12*coarse+.10*n+.06*Math.sin(y*Math.PI/12);
    case 'clay': return .72+.11*Math.sin((y+3*Math.sin(x*Math.PI/64))*Math.PI/16)+.10*n;
    case 'sand': return .80+.14*n+.04*coarse+.03*Math.cos(y*Math.PI/16);
    case 'gravel': return .44+.40*coarse+.16*n;
    case 'barrel': return (x<3?.62:.92)+.05*n;
    case 'sewer': return (x<4?.54:.83)+.10*coarse+.06*n;
    case 'jacket': return (y>23&&y<29?.60:.95)+.03*n;
    case 'conduit': return (y>25&&y<29?1.0:.88)+.02*n;
    case 'chevron': {
      const d = (x + y) % 32;
      return (y < 10 || y > 118) ? 0.55 + 0.08 * n : (d < 16 ? 0.96 : 0.36) + 0.04 * n;
    }
    case 'caution': {
      const d = (x + y) % 32;
      return d < 16 ? 0.96 : 0.22;
    }
    case 'shoring': {
      const rib = (x % 32) < 8 ? 0.68 : (x % 32) < 16 ? 0.88 : 0.78;
      return rib + 0.06 * coarse + 0.04 * n;
    }
    case 'glass': {
      const frame = x < 6 || x > 121 || y < 6 || y > 121 || Math.abs(x - 64) < 3 || Math.abs(y - 64) < 3;
      return frame ? 0.26 : 0.66 + 0.22 * (y / size) + 0.04 * noise(x >> 3, y >> 3);
    }
    case 'facade': {
      const window=x>20&&x<108&&y>24&&y<92;
      if(window){
        if(y>88) return .25; // recessed lintel shadow
        if(y<28) return .82; // sill highlight
        return x<25||x>103||Math.abs(x-64)<2||Math.abs(y-58)<2?.28:.44+.16*y/size;
      }
      if(y<8) return .62; // floor band course
      const course = y % 16 < 2 ? 0.85 : 0.94;
      return course + .05*n + 0.02*coarse;
    }
    default: throw new Error('Unknown material pattern '+kind);
  }
}

export function createSurfaceLibrary() {
  const textures=new Map(), bumpTextures=new Map(), trackedMaterials=new Set();
  let bumpEnabled=true;
  function makeDataTex(key, sampleFn) {
    const pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      const i=(y*size+x)*4, v=Math.round(255*Math.min(1,Math.max(0,sampleFn(x,y))));
      pixels[i]=pixels[i+1]=pixels[i+2]=v;pixels[i+3]=255;
    }
    const t=new THREE.DataTexture(pixels,size,size);
    t.name=key;t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
    t.generateMipmaps=true;t.needsUpdate=true;
    return t;
  }
  const BUMP_SCALES = {
    asphalt: 0.032, concrete: 0.022, curb: 0.026, grass: 0.04,
    earth: 0.06, compacted: 0.045, clay: 0.038, sand: 0.035, gravel: 0.075,
    facade: 0.055, iron: 0.03, drain: 0.05, sewer: 0.035, barrel: 0.015,
    jacket: 0.012, conduit: 0.01, shoring: 0.04, chevron: 0.015,
  };
  return {
    texture(kind) {
      if(!textures.has(kind)) textures.set(kind,makeDataTex(kind,(x,y)=>grain(kind,x,y)));
      return textures.get(kind);
    },
    bumpTexture(kind) {
      const bKey=`${kind}_bump`;
      if(!bumpTextures.has(bKey)) bumpTextures.set(bKey,makeDataTex(bKey,(x,y)=>Math.min(1,Math.max(0,(grain(kind,x,y)-0.5)*1.3+0.5))));
      return bumpTextures.get(bKey);
    },
    material(kind,parameters={}) {
      const useBump=parameters.bumpMap!==null && kind!=='glass' && kind!=='caution';
      const mat=new THREE.MeshStandardMaterial({
        map:this.texture(kind),
        ...(useBump ? { bumpMap: this.bumpTexture(kind), bumpScale: bumpEnabled ? (parameters.bumpScale ?? BUMP_SCALES[kind] ?? 0.02) : 0 } : {}),
        ...parameters,
      });
      mat.userData.patternKind=kind;
      mat.userData.baseBumpScale=parameters.bumpScale ?? BUMP_SCALES[kind] ?? 0.02;
      trackedMaterials.add(mat);
      return mat;
    },
    setQuality(tier) {
      bumpEnabled = tier !== 'low';
      for (const m of trackedMaterials) {
        if (!m || m.userData.noBump) continue;
        const kind = m.userData.patternKind;
        if (!kind) continue;
        const targetBump = bumpEnabled && kind !== 'glass' && kind !== 'caution' ? this.bumpTexture(kind) : null;
        if (m.bumpMap !== targetBump) {
          m.bumpMap = targetBump;
          m.needsUpdate = true;
        }
        m.bumpScale = targetBump ? (m.userData.baseBumpScale ?? 0.02) : 0;
      }
    },
    dispose(){
      for(const t of textures.values())t.dispose();
      for(const t of bumpTextures.values())t.dispose();
      textures.clear();bumpTextures.clear();trackedMaterials.clear();
    }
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
