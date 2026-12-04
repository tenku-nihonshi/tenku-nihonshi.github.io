import * as THREE from 'three';
// 地形シーン(サムネ・試し動画と同じ中身)。q: Map風 {get(key)}、renderer: 共有のWebGLRenderer
export async function createScene(q, renderer) {
  
  const W = +(q.get('w')||1280), H = +(q.get('h')||720), SS = +(q.get('ss')||2);
  const SET = q.get('set') ? 'sets/'+q.get('set')+'/' : '';
  const loadBin = async (name) => { const t = await (await fetch(SET+name+'.gz.txt'+(q.get('tv')?'?v='+q.get('tv'):''))).text(); const b = Uint8Array.from(atob(t), c => c.charCodeAt(0));
    return await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); };
  const meta = await (await fetch(SET+'meta.json')).json();
  const buf = await loadBin('dem');
  const dem = new Float32Array(buf);
  const RECON = q.get('recon');                       // 昔の城と町の再現(地形の削り・盛り+建物の形)
  if (RECON) { try { const dd = new Float32Array(await loadBin(RECON+'_dd')); for (let i=0;i<dem.length;i++) dem[i] += dd[i]; } catch(e) {} }
  const gw = meta.gw, gh = meta.gh;
  const ADD = q.get('add');                            // 足す地形(例: 富士山)。raise で 0〜1 倍に育てる
  const addIn = ADD ? new Float32Array(await loadBin(ADD)) : null;
  let raise = ADD ? +(q.get('raise')||1) : 0;
  const comb = (b, a) => { if (b >= -40) return b + a; const u = Math.min(Math.max(a/30, 0), 1), k = u*u*(3-2*u); return b + (a - b)*k; };   // 海の底もなめらかに持ち上がる
  const sizeX = 100, sizeZ = sizeX * gh / gw;        // 東西100、南北はそれに合わせる
  const exag = +(q.get('exag')||0.06);                // 1m あたりの高さ(見た目用に強調)
  const level = +(q.get('level')||-999);
  const HC = +(q.get('hcomp')||60);                    // これより高い山は低めに見せる(平野の水が主役)
  const yOf = h => (h <= HC ? Math.max(h,-2) : HC + (h-HC)*0.25) * exag;              // この標高以下を水にする
  
  
  const scene = new THREE.Scene();
  const fogCol = new THREE.Color(q.get('fog')||'#c9d9e6');
  scene.background = fogCol; scene.fog = new THREE.Fog(fogCol, 60, 190);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({ side:THREE.BackSide, depthWrite:false,
    uniforms:{ top:{value:new THREE.Color(q.get('skytop')||'#5d8fc9')}, hor:{value:fogCol} },
    vertexShader:'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader:'uniform vec3 top; uniform vec3 hor; varying vec3 vP; void main(){ float h=clamp(normalize(vP).y*2.2,0.,1.); gl_FragColor=vec4(mix(hor,top,pow(h,0.8)),1.); }'}));
  if (q.get('block')!=='1') scene.add(sky);
  
  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, gw-1, gh-1);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position;
  const hAttr = new Float32Array(pos.count);
  const aAttr = new Float32Array(pos.count);
  for (let i=0;i<pos.count;i++){ const a = addIn ? addIn[i]*raise : 0; const hh = addIn ? comb(dem[i], a) : dem[i]; hAttr[i]=hh; aAttr[i]=a; pos.setY(i, yOf(hh)); }
  geo.setAttribute('hgt', new THREE.BufferAttribute(hAttr,1));
  geo.setAttribute('addh', new THREE.BufferAttribute(aAttr,1));
  geo.computeVertexNormals();
  
  const tex = await new THREE.TextureLoader().loadAsync(SET+(q.get('tex')||'tex')+'.jpg'+(q.get('tv')?'?v='+q.get('tv'):''));
  let tex2 = tex; try { tex2 = await new THREE.TextureLoader().loadAsync(SET+'tex2.jpg'); tex2.colorSpace = THREE.SRGBColorSpace; } catch(e) {}
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  
  const mat = new THREE.ShaderMaterial({
    uniforms:{ snow:{value:+(q.get('snow')||99999)}, tex:{value:tex}, tex2:{value:tex2}, wipe:{value:+(q.get('wipe')||-1)}, mono:{value:0}, level:{value:level}, sun:{value:new THREE.Vector3(-0.5,0.8,0.35).normalize()},
               fogColor:{value:fogCol}, fogNear:{value:60}, fogFar:{value:190}, sat:{value:+(q.get('sat')||1.35)}, fogDesat:{value:+(q.get('fogdesat')||0.6)}, seaMute:{value:+(q.get('seamute')||0)}, lightK:{value:+(q.get('lightk')||0.6)}, time:{value:0}, exagU:{value:exag}, hypso:{value:+(q.get('hypso')||0)}, grade:{value:+(q.get('grade')||0)}, outerMode:{value:0}, edgeOn:{value: meta.outer ? 0 : 1} },
    vertexShader:`attribute float hgt; attribute float addh; varying float vAdd; varying float vH; varying vec2 vUv; varying vec3 vN; varying float vDist; varying vec3 vWP;
      void main(){ vH=hgt; vAdd=addh; vUv=uv; vN=normalize(normalMatrix*normal); vWP=(modelMatrix*vec4(position,1.)).xyz; vec4 mv=modelViewMatrix*vec4(position,1.); vDist=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader:`uniform sampler2D tex; uniform sampler2D tex2; uniform float wipe; uniform float mono; uniform float level; uniform vec3 sun; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; uniform float sat; uniform float time; uniform float exagU; uniform float hypso; uniform float fogDesat; uniform float seaMute; uniform float lightK; uniform float outerMode; uniform float edgeOn; uniform float grade; uniform sampler2D shadowMap; uniform mat4 shadowMat; uniform float useShadow; uniform float snow;
      varying float vAdd; varying float vH; varying vec2 vUv; varying vec3 vN; varying float vDist; varying vec3 vWP;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float lamM0(vec3 n){ return clamp(dot(n, normalize(vec3(-0.55,0.62,0.45))),0.,1.); }
      float fbm(vec2 p){ float a=.5, s=0.; for(int k=0;k<4;k++){ s+=a*vnoise(p); p*=2.07; a*=.5; } return s; }
      void main(){
        vec3 c = texture2D(tex, vUv).rgb;
        bool noPhoto = dot(c, vec3(.333)) < 0.035;                       // 写真が無い所(海の外側など)
        float wu = (vWP.x + 50.) / 100.;
        if (wipe > -0.5) {                         // 昔の写真へ拭き取り切り替え(左側が昔)
          vec3 o = outerMode > 0.5 ? c : texture2D(tex2, vUv).rgb; float g = dot(o, vec3(.299,.587,.114)); o = vec3(g)*vec3(1.04,1.0,0.92) * (outerMode > 0.5 ? 0.8 : 1.0);
          float k = smoothstep(wipe-0.004, wipe+0.004, wu);
          c = mix(o, c, k);
          c += vec3(1.0) * (1. - smoothstep(0., 0.006, abs(wu - wipe))) * 0.9;   // 境目の白い線
        }
        float l = dot(c, vec3(.299,.587,.114)); c = max(mix(vec3(l), c, sat), 0.);      // 色を少し鮮やかに
        c = pow(c, vec3(0.92))*1.08; c = (c-0.5)*1.18+0.5;
        vec3 n = normalize(vN); float lam = clamp(dot(n, normalize(vec3(-0.4,0.85,0.3))),0.,1.);
        c *= (1.15 - lightK) + lightK*lam;
        if (vAdd > 1.) {                                  // 足した山: 林→草地→赤茶の砂れき→雪(標高で)
          float nz = fbm(vWP.xz*1.7), nz2 = fbm(vWP.xz*6.0);
          vec3 forest = mix(vec3(0.13,0.22,0.11), vec3(0.20,0.30,0.14), nz2);
          vec3 shrub = mix(vec3(0.30,0.31,0.20), vec3(0.38,0.36,0.24), nz2);
          vec3 scoria = mix(vec3(0.33,0.25,0.22), vec3(0.42,0.33,0.29), nz2);
          float e1 = vH + (nz-0.5)*260.;
          vec3 mc = mix(forest, shrub, smoothstep(1500., 2100., e1)); mc = mix(mc, scoria, smoothstep(2250., 2650., e1));
          float sl = snow + (nz-0.5)*380. + (nz2-0.5)*160.;
          mc = mix(mc, vec3(0.93,0.95,0.98), smoothstep(sl-40., sl+40., vH));
          float wM = smoothstep(700., 1700., e1) * smoothstep(12., 120., vAdd);   // 下のほうは持ち上がった街の写真のまま
          if (noPhoto && vH - vAdd < 3.) { vec3 bed = mix(vec3(0.34,0.33,0.28), vec3(0.42,0.40,0.33), nz2);      // 海の底だった所は、かわいた砂の色
            c = mix(c, bed * (0.45 + 0.7*lamM0(n)), smoothstep(-40., -20., vH)); }
          float lamM = clamp(dot(n, normalize(vec3(-0.55,0.62,0.45))),0.,1.);
          c = mix(c, mc * (0.30 + 0.95*lamM), wM);
        }
        if (grade > 0.) c *= mix(vec3(1.), mix(vec3(0.88,0.93,1.04), vec3(1.07,1.0,0.88), lam), grade);   // 日なたは暖かく、かげは青く
        if (useShadow > 0.5) { vec4 ls = shadowMat*vec4(vWP,1.); vec3 sc = ls.xyz/ls.w*0.5+0.5; float sh=0.;
          for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ float d=texture2D(shadowMap, sc.xy+vec2(i,j)/4096.).r; sh += (sc.z-0.0004 > d) ? 1. : 0.; }
          c *= 1. - 0.5*sh/9.; }
        bool sea = vH < -40. || (noPhoto && vH < 3.);
        if (sea || vH < level) {                                              // 海と、水に沈める所
          float d = sea ? 1. : clamp((level - vH)/12., 0., 1.);
          vec3 shallow = vec3(0.05,0.62,0.95), deep = vec3(0.0,0.27,0.65);
          vec3 w = sea ? mix(vec3(0.03,0.2,0.42), deep, smoothstep(-3., 0., level)) : mix(shallow, deep, d);
          c = mix(c, w, 0.985);
          // さざ波の向きを少し揺らして、太陽のきらめきを出す
          vec2 q = vWP.xz*0.9 + vec2(time*0.25, time*0.15);
          vec3 nW = normalize(vec3((fbm(q+vec2(.13,0.))-fbm(q))*2.5, 1.0, (fbm(q+vec2(0.,.13))-fbm(q))*2.5));
          vec3 V = normalize(cameraPosition - vWP); vec3 L = normalize(vec3(-0.35,0.55,-0.75));
          float spec = pow(max(dot(reflect(-L, nW), V), 0.), 90.);
          float fres = pow(1. - max(dot(nW, V), 0.), 3.);
          c += vec3(1.0,0.97,0.9)*spec*(sea ? 0.25 : 0.7) + vec3(0.75,0.88,1.0)*fres*0.25;
          // 岸の白い泡(水深0.6m以内)
          float shore = sea ? 0. : 1. - smoothstep(0., 0.25, level - vH);
          float foam = smoothstep(0.62, 0.8, fbm(vWP.xz*14. + time*0.6)) * shore;
          c = mix(c, vec3(0.97), foam*0.85);
          if (sea) c = mix(c, vec3(0.40,0.50,0.58), seaMute);
        } else if (vH < level + 0.8) { c = mix(c, vec3(1.0), 0.35); } else if (level > -100.) { c *= 0.88; }          // 岸を白く
        if (hypso > 0.01 && !sea && vH >= level) {                            // 標高を色で見せる(低い=緑青 → 高い=橙・赤)
          float h = clamp(vH / 30., 0., 1.);
          vec3 ramp = h < 0.33 ? mix(vec3(0.10,0.45,0.55), vec3(0.35,0.70,0.30), h/0.33) : (h < 0.66 ? mix(vec3(0.35,0.70,0.30), vec3(0.98,0.75,0.20), (h-0.33)/0.33) : mix(vec3(0.98,0.75,0.20), vec3(0.90,0.25,0.15), (h-0.66)/0.34));
          if (vH > 60.) ramp = mix(ramp, vec3(0.55,0.45,0.38), clamp((vH-60.)/200., 0., 1.));
          c = mix(c, ramp * (0.55 + 0.6*lam), hypso);
        }
        float f = 1. - exp(-max(vDist - fogNear*0.5, 0.) / fogFar);            // 遠くほど空気でかすむ
        float e = min(min(vUv.x, 1.-vUv.x), min(vUv.y, 1.-vUv.y));
        float ef = (outerMode > 0.5 || edgeOn > 0.5) ? 1. - smoothstep(0.0, 0.07, e) : 0.;
        float gl = dot(c, vec3(.299,.587,.114)); c = mix(c, vec3(gl), f*fogDesat);   // 遠くは色も薄く
        gl_FragColor = vec4(mix(c, fogColor, max(min(f, 0.93), ef)), 1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geo, mat); scene.add(mesh);
  let outerUpd = null;
  if (meta.outer) {
    // まわりの広い地形(画面の端まで地面が続くように)。解像度は粗め、内側の上には描かない
    const ob = meta.outer.bbox, [lon0,lat0,lon1,lat1] = meta.bbox;
    const merc = la => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360)), dm = merc(lat1) - merc(lat0);
    const oW = (ob[2]-ob[0])/(lon1-lon0)*sizeX, oH = (merc(ob[3])-merc(ob[1]))/dm*sizeZ;
    const cx = -sizeX/2 + ((ob[0]+ob[2])/2 - lon0)/(lon1-lon0)*sizeX, ztop = -sizeZ/2 + (merc(lat1)-merc(ob[3]))/dm*sizeZ;
    const od = new Float32Array(await loadBin('outer')); const ogw = meta.outer.gw, ogh = meta.outer.gh;
    const addOut = ADD ? new Float32Array(await loadBin(ADD+'_outer')) : null;
    const og = new THREE.PlaneGeometry(oW, oH, ogw-1, ogh-1); og.rotateX(-Math.PI/2); og.translate(cx, -0.03, ztop + oH/2);
    const opos = og.attributes.position, oh = new Float32Array(opos.count), oa = new Float32Array(opos.count);
    const oUnder = new Uint8Array(opos.count);
    for (let i=0;i<opos.count;i++){ if (RECON && od[i] < -40) od[i] = 0.3; const ox=opos.getX(i), oz=opos.getZ(i); const under = RECON && Math.abs(ox) < sizeX/2-0.4 && Math.abs(oz) < sizeZ/2-0.4; oUnder[i] = under ? 1 : 0;
      const a = addOut ? addOut[i]*raise : 0; const hh = addOut ? comb(od[i], a) : od[i]; oh[i]=hh; oa[i]=a;
      opos.setY(i, yOf(hh) - (under ? 3 : 0.03)); }
    og.setAttribute('hgt', new THREE.BufferAttribute(oh,1)); og.setAttribute('addh', new THREE.BufferAttribute(oa,1)); og.computeVertexNormals();
    outerUpd = (r) => { for (let i=0;i<opos.count;i++){ const a = addOut[i]*r; const hh = comb(od[i], a); oh[i]=hh; oa[i]=a; opos.setY(i, yOf(hh) - (oUnder[i] ? 3 : 0.03)); }
      opos.needsUpdate = true; og.attributes.hgt.needsUpdate = true; og.attributes.addh.needsUpdate = true; og.computeVertexNormals(); };
    const otex = await new THREE.TextureLoader().loadAsync(SET+(q.get('otex')||'outer')+'.jpg'+(q.get('tv')?'?v='+q.get('tv'):'')); otex.colorSpace = THREE.SRGBColorSpace; otex.anisotropy = 8;
    const omat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, mat.uniforms, { tex:{value:otex}, outerMode:{value:1} }),
      vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, polygonOffset:true, polygonOffsetFactor:2, polygonOffsetUnits:2 });
    const om = new THREE.Mesh(og, omat); om.renderOrder = -1; scene.add(om);
    mat.uniforms.fogNear.value = 40; mat.uniforms.fogFar.value = +(q.get('haze')||150);
  }
  if (q.get('block')==='1') {
    // 立体模型(ジオラマ)の側面を作る:地層の縞模様+沈んだ所は水の青
    const D = +(q.get('depth')||6);
    const edges = [];
    for (let x=0;x<gw;x++) edges.push(x);                         // 北
    for (let z=1;z<gh;z++) edges.push(z*gw+gw-1);                 // 東
    for (let x=gw-2;x>=0;x--) edges.push((gh-1)*gw+x);            // 南
    for (let z=gh-2;z>0;z--) edges.push(z*gw);                    // 西
    edges.push(0);
    const vp=[], vh=[], idx=[];
    for (const i of edges){ const x=pos.getX(i), z=pos.getZ(i), hh=dem[i];
      const top = Math.max(hh, level>-100?level:hh, -2)*exag;
      vp.push(x,top,z, x,-D,z); vh.push(hh, -999); }
    for (let k=0;k<edges.length-1;k++){ const a=k*2,b=a+1,c=a+2,d=a+3; idx.push(a,b,c, c,b,d); }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(vp,3));
    sg.setAttribute('hgt', new THREE.Float32BufferAttribute(vh,1));
    sg.setIndex(idx); sg.computeVertexNormals();
    const sm = new THREE.ShaderMaterial({ side:THREE.DoubleSide,
      uniforms:{ exag:{value:exag}, level:{value:level}, D:{value:D} },
      vertexShader:`varying float vY; varying vec3 vW; void main(){ vY=position.y; vW=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader:`uniform float exag; uniform float level; uniform float D; varying float vY; varying vec3 vW;
        void main(){
          float m = vY/exag;                          // 標高(m)に戻す
          vec3 c;
          if (vY > 0.0 && m <= level + 0.01) { c = vec3(0.10,0.55,0.90); }
          else {
            float t = clamp(-vY/D,0.,1.);
            float band = 0.5+0.5*sin(vY*9.0 + sin(vW.x*0.35)*1.2);
            vec3 a = vec3(0.62,0.46,0.30), b = vec3(0.45,0.31,0.20);
            c = mix(a,b,band); c *= (1.0 - 0.55*t);
          }
          float side = abs(dot(normalize(cross(dFdx(vW),dFdy(vW))), vec3(1.,0.,0.)));
          c *= 0.75 + 0.35*side;
          gl_FragColor = vec4(c,1.);
          #include <colorspace_fragment>
        }`});
    scene.add(new THREE.Mesh(sg, sm));
    scene.fog = null; mat.uniforms.fogNear.value = 1e5; mat.uniforms.fogFar.value = 2e5;
    const bg = new THREE.Color(q.get('bg')||'#0d1726'); scene.background = bg;
  }
  
  
  
  let bmat = null, shadowScene = null;
  const SUN = new THREE.Vector3(-0.55, 0.62, 0.42).normalize();   // 建物の影を作る太陽の向き
  const shadowRT = new THREE.WebGLRenderTarget(4096, 4096, { depthTexture: new THREE.DepthTexture(4096, 4096), depthBuffer: true });
  const lightCam = new THREE.OrthographicCamera(-sizeX*0.62, sizeX*0.62, sizeX*0.62, -sizeX*0.62, 1, 400);
  lightCam.position.copy(SUN).multiplyScalar(200); lightCam.lookAt(0,0,0); lightCam.updateMatrixWorld(); lightCam.updateProjectionMatrix();
  const shadowMat = new THREE.Matrix4().multiplyMatrices(lightCam.projectionMatrix, lightCam.matrixWorldInverse);
  Object.assign(mat.uniforms, { shadowMap:{value:shadowRT.depthTexture}, shadowMat:{value:shadowMat}, useShadow:{value:0} });
  if (q.get('bldg')==='1') {
    // PLATEAU の建物。高さは実物どおりの縮尺(地形だけ強調)。面はくっきり、足元は少し暗く、影も落とす。
    const [lon0,lat0,lon1,lat1] = meta.bbox;
    const real = sizeX / ((lon1-lon0) * 111320 * Math.cos((lat0+lat1)/2*Math.PI/180));   // 1mあたりの実寸
    const bmul = +(q.get('bscale')||1);
    const pb = new Float32Array(await loadBin('bldg_pos'));
    const ib = new Uint32Array(await loadBin('bldg_idx'));
    const nv = pb.length/3, gnd = new Float32Array(nv), agl = new Float32Array(nv);
    const demAt = (x, z) => { const fx = Math.min(gw-1.001, Math.max(0, (x+sizeX/2)/sizeX*(gw-1))), fz = Math.min(gh-1.001, Math.max(0, (z+sizeZ/2)/sizeZ*(gh-1)));
      const i = Math.floor(fx), j = Math.floor(fz), u = fx-i, v = fz-j, k = j*gw+i;
      return (dem[k]*(1-u)+dem[k+1]*u)*(1-v) + (dem[k+gw]*(1-u)+dem[k+gw+1]*u)*v; };
    for (let i=0;i<nv;i++){ const x=pb[i*3], h=pb[i*3+1], z=pb[i*3+2]; const g = Math.max(demAt(x,z), -2);
      gnd[i] = g; agl[i] = Math.max(h - g, 0); pb[i*3+1] = g*exag; }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(pb,3)); bg.setIndex(new THREE.BufferAttribute(ib,1));
    bg.setAttribute('gnd', new THREE.BufferAttribute(gnd,1)); bg.setAttribute('agl', new THREE.BufferAttribute(agl,1));
    const vtx = `uniform float grow; uniform float realU; attribute float gnd; attribute float agl; varying vec3 vWP; varying float vDist; varying float vAgl; varying float vElev;
        void main(){ vec3 p=position; p.y += agl*realU*grow; vAgl=agl*grow; vElev=gnd+agl*grow; vWP=(modelMatrix*vec4(p,1.)).xyz; vec4 mv=modelViewMatrix*vec4(p,1.); vDist=-mv.z; gl_Position=projectionMatrix*mv; }`;
    const growU = {value:+(q.get('grow')||1)}, realU = {value: real*bmul};
    bmat = new THREE.ShaderMaterial({ uniforms:{ level:mat.uniforms.level, wipe:mat.uniforms.wipe, grow:growU, realU,
        fogColor:mat.uniforms.fogColor, fogNear:mat.uniforms.fogNear, fogFar:mat.uniforms.fogFar,
        shadowMap:mat.uniforms.shadowMap, shadowMat:mat.uniforms.shadowMat, sunB:{value:SUN}, tex:mat.uniforms.tex, sizeZ:{value:sizeZ} },
      vertexShader: vtx,
      fragmentShader:`uniform float level; uniform float wipe; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; uniform sampler2D shadowMap; uniform mat4 shadowMat; uniform vec3 sunB; uniform sampler2D tex; uniform float sizeZ;
        varying vec3 vWP; varying float vDist; varying float vAgl; varying float vElev;
        float shadowAt(vec3 wp){ vec4 l = shadowMat*vec4(wp,1.); vec3 c = l.xyz/l.w*0.5+0.5; float s=0.;
          for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ float d=texture2D(shadowMap, c.xy+vec2(i,j)/4096.).r; s += (c.z-0.0006 > d) ? 1. : 0.; } return s/9.; }
        void main(){
          if (wipe > -0.5 && (vWP.x + 50.)/100. < wipe) discard;
          vec3 n = normalize(cross(dFdx(vWP), dFdy(vWP)));             // 面ごとの向き(角をくっきり)
          float roof = step(0.6, n.y);
          float sh = shadowAt(vWP + n*0.02);
          float lam = max(dot(n, sunB), 0.) * (1. - 0.7*sh);
          vec2 puv = vec2((vWP.x + 50.)/100., 1. - (vWP.z + sizeZ*0.5)/sizeZ);
          vec3 ph = texture2D(tex, puv).rgb; float pl = dot(ph, vec3(.299,.587,.114));
          vec3 roofC = mix(vec3(0.9), clamp(ph*1.25 + 0.08, 0., 1.), 0.75);     // 屋上は空中写真の色(本物の屋根の色)
          vec3 wallC = mix(vec3(0.84,0.86,0.89), vec3(0.84,0.86,0.89)*(0.85+0.3*pl), 0.6);
          vec3 base = mix(wallC, roofC, roof);
          vec3 c = base * (0.5 + 0.55*lam) + vec3(0.03,0.05,0.09)*(1.-roof);   // 壁は少し青み(空の照り返し)
          c *= mix(0.62, 1., smoothstep(0., 9., vAgl));                         // 足元を暗く(接地感)
          if (vElev < level) { float d = clamp((level-vElev)/12.,0.,1.); c = mix(c, mix(vec3(0.08,0.6,0.92), vec3(0.0,0.27,0.65), d), 0.78); }
          float f = 1. - exp(-max(vDist - fogNear*0.5, 0.) / fogFar);
          float gl = dot(c, vec3(.299,.587,.114)); c = mix(c, vec3(gl), f*fogDesat);
          gl_FragColor = vec4(mix(c, fogColor, min(f, 0.93)), 1.);
          #include <colorspace_fragment>
        }`});
    scene.add(new THREE.Mesh(bg, bmat));
    shadowScene = new THREE.Scene();
    shadowScene.add(new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms:{grow:growU, realU}, vertexShader: vtx, fragmentShader:'void main(){ gl_FragColor=vec4(1.); }' })));
    mat.uniforms.useShadow.value = 1;
  }
  if (RECON) {
    // 再現の形: 頂点 = x, z, 足元の標高, 足元からの高さ, 色(直線), 種類(0ふつう 1水 2石垣 3金)
    const [lon0,lat0,lon1,lat1] = meta.bbox;
    const real = sizeX / ((lon1-lon0) * 111320 * Math.cos((lat0+lat1)/2*Math.PI/180));
    const V = new Float32Array(await loadBin(RECON+'_mesh')), I = new Uint32Array(await loadBin(RECON+'_idx'));
    const n = V.length/8, P = new Float32Array(n*3), G = new Float32Array(n), A = new Float32Array(n), Cc = new Float32Array(n*3), K = new Float32Array(n);
    for (let i=0;i<n;i++){ P[i*3]=V[i*8]; P[i*3+2]=V[i*8+1]; G[i]=V[i*8+2]; A[i]=V[i*8+3]; Cc[i*3]=V[i*8+4]; Cc[i*3+1]=V[i*8+5]; Cc[i*3+2]=V[i*8+6]; K[i]=V[i*8+7]; }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(P,3)); rg.setIndex(new THREE.BufferAttribute(I,1));
    rg.setAttribute('gnd', new THREE.BufferAttribute(G,1)); rg.setAttribute('agl', new THREE.BufferAttribute(A,1));
    rg.setAttribute('col', new THREE.BufferAttribute(Cc,3)); rg.setAttribute('kind', new THREE.BufferAttribute(K,1));
    const ru = { exagU:{value:exag}, hcU:{value:HC}, realU:{value: real*(+(q.get('pscale')||1))}, grow:{value:1} };
    const rvtx = `uniform float exagU; uniform float hcU; uniform float realU; uniform float grow; attribute float gnd; attribute float agl; attribute vec3 col; attribute float kind;
      varying vec3 vWP; varying float vDist; varying vec3 vCol; varying float vKind; varying float vAgl;
      void main(){ float h = gnd <= hcU ? max(gnd,-2.) : hcU + (gnd-hcU)*0.25; vec3 p = position; p.y = h*exagU + agl*realU*grow;
        vCol=col; vKind=kind; vAgl=agl; vWP=(modelMatrix*vec4(p,1.)).xyz; vec4 mv=modelViewMatrix*vec4(p,1.); vDist=-mv.z; gl_Position=projectionMatrix*mv; }`;
    const rmat = new THREE.ShaderMaterial({ side:THREE.DoubleSide, uniforms: Object.assign({}, ru, { fogColor:mat.uniforms.fogColor, fogNear:mat.uniforms.fogNear, fogFar:mat.uniforms.fogFar, fogDesat:mat.uniforms.fogDesat,
        shadowMap:mat.uniforms.shadowMap, shadowMat:mat.uniforms.shadowMat, sunB:{value:SUN}, time:mat.uniforms.time }),
      vertexShader: rvtx,
      fragmentShader:`uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; uniform float fogDesat; uniform sampler2D shadowMap; uniform mat4 shadowMat; uniform vec3 sunB; uniform float time;
        varying vec3 vWP; varying float vDist; varying vec3 vCol; varying float vKind; varying float vAgl;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float shadowAt(vec3 wp){ vec4 l = shadowMat*vec4(wp,1.); vec3 c = l.xyz/l.w*0.5+0.5; float s=0.;
          for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ float d=texture2D(shadowMap, c.xy+vec2(i,j)/4096.).r; s += (c.z-0.0005 > d) ? 1. : 0.; } return s/9.; }
        void main(){
          vec3 n = normalize(cross(dFdx(vWP), dFdy(vWP))); if (!gl_FrontFacing) n = -n; if (n.y < -0.2) n = -n;
          float sh = shadowAt(vWP + n*0.015);
          float lam = max(dot(n, sunB), 0.) * (1. - 0.65*sh);
          vec3 base = vCol;
          if (vKind > 1.5 && vKind < 2.5) {        // 石垣: 石の積み目を少しだけ
            float row = floor(vWP.y*70.); vec2 g = vec2((vWP.x + vWP.z)*42. + row*0.5, vWP.y*70.);   // 約1.3m の石(段ごとにずらす)
            float r = hash(floor(g)); base *= 0.8 + 0.34*r;
            float e = min(fract(g.x), fract(g.y)); base *= mix(0.68, 1., smoothstep(0.03, 0.14, e)); }
          if (vKind < 0.5 && n.y > 0.35 && n.y < 0.97) {   // 瓦の筋(斜面に沿う溝)。近いときだけ
            vec2 dir = normalize(vec2(-n.z, n.x)); float t = dot(vWP.xz, dir)*190.;
            float k = 1. - smoothstep(3., 9., vDist);
            base *= mix(1., 0.8 + 0.2*smoothstep(0.15, 0.45, abs(fract(t)-0.5)*2.), k); }
          vec3 c = base * (vec3(0.52,0.56,0.64) + vec3(0.72,0.66,0.56)*lam) + vec3(0.03,0.04,0.06)*(1.-n.y);
          if (vKind > 2.5) { vec3 V = normalize(cameraPosition - vWP); float sp = pow(max(dot(reflect(-sunB, n), V), 0.), 18.); c += vec3(1.,0.85,0.45)*sp*0.8 + base*0.25; }
          if (vKind > 0.5 && vKind < 1.5) {          // 水面: 空の映り込み+さざ波のきらめき
            vec3 V = normalize(cameraPosition - vWP); vec2 q2 = vWP.xz*3. + vec2(time*0.2, time*0.13);
            vec3 nw = normalize(vec3(sin(q2.x*1.7+q2.y)*0.06, 1., cos(q2.y*2.1-q2.x*0.7)*0.06));
            float fr = pow(1. - max(dot(nw, V), 0.), 4.);
            c = mix(vec3(0.07,0.15,0.20), fogColor*0.95, 0.12 + 0.75*fr) + vec3(1.,0.95,0.85)*pow(max(dot(reflect(-sunB, nw), V), 0.), 120.)*0.8; }
          float f = 1. - exp(-max(vDist - fogNear*0.5, 0.) / fogFar);
          float gl = dot(c, vec3(.299,.587,.114)); c = mix(c, vec3(gl), f*fogDesat);
          gl_FragColor = vec4(mix(c, fogColor, min(f, 0.93)), 1.);
          #include <colorspace_fragment>
        }`});
    scene.add(new THREE.Mesh(rg, rmat));
    if (!shadowScene) shadowScene = new THREE.Scene();
    shadowScene.add(new THREE.Mesh(rg, new THREE.ShaderMaterial({ side:THREE.DoubleSide, uniforms: ru, vertexShader: rvtx, fragmentShader:'void main(){ gl_FragColor=vec4(1.); }' })));
    mat.uniforms.useShadow.value = 1;
  }
  // 輪郭線:奥行きの急な変化(建物の角・崖)に細い線を引く
  const DW = renderer.domElement.width, DH = renderer.domElement.height;
  const mainRT = new THREE.WebGLRenderTarget(DW, DH, { depthTexture: new THREE.DepthTexture(DW, DH), depthBuffer: true });
  mainRT.texture.colorSpace = THREE.SRGBColorSpace;
  const outline = +(q.get('outline')|| (q.get('bldg')==='1' ? 0.55 : 0));
  const post = new THREE.Mesh(new THREE.PlaneGeometry(2,2), new THREE.ShaderMaterial({ depthTest:false, depthWrite:false,
    uniforms:{ col:{value:mainRT.texture}, dep:{value:mainRT.depthTexture}, px:{value:new THREE.Vector2(1.5/DW, 1.5/DH)}, amt:{value:outline}, cn:{value:0.5}, cf:{value:600}, grade:{value:+(q.get('grade')||0)} },
    vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader:`uniform sampler2D col; uniform sampler2D dep; uniform vec2 px; uniform float amt; uniform float cn; uniform float cf; uniform float grade; varying vec2 vUv;
      float lz(vec2 uv){ float d = texture2D(dep, uv).r; return cn*cf/(cf - d*(cf-cn)); }
      void main(){ vec4 c = texture2D(col, vUv);
        if (amt > 0.) { float z0=lz(vUv), zl=lz(vUv-vec2(px.x,0.)), zr=lz(vUv+vec2(px.x,0.)), zu=lz(vUv+vec2(0.,px.y)), zd=lz(vUv-vec2(0.,px.y));
          float lap = max(abs(zl+zr-2.*z0), abs(zu+zd-2.*z0)) / z0;
          float e = smoothstep(0.004, 0.012, lap) * (1. - smoothstep(70., 120., z0));
          c.rgb = mix(c.rgb, c.rgb*0.45, e*amt); }
        vec2 vv = (vUv - 0.5) * vec2(1.0, 0.75); c.rgb *= 1. - 0.28*smoothstep(0.25, 0.75, length(vv));   // 周りを少し暗く(目線を真ん中へ)
        if (grade > 0.) { vec3 g3 = c.rgb; float l = dot(g3, vec3(.299,.587,.114)); g3 = mix(vec3(l), g3, 1. + 0.12*grade); g3 = mix(g3, g3*g3*(3.-2.*g3), 0.35*grade); c.rgb = g3; }
        gl_FragColor = c; }`}));
  const postScene = new THREE.Scene(); postScene.add(post); const postCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const draw = () => {
    if (shadowScene) { renderer.setRenderTarget(shadowRT); renderer.clear(); renderer.render(shadowScene, lightCam); }
    renderer.setRenderTarget(mainRT); renderer.clear(); renderer.render(scene, cam);
    renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  };
  const cam = new THREE.PerspectiveCamera(+(q.get('fov')||38), W/H, 0.5, 600);
  const p = (q.get('cam')||'18,26,68').split(',').map(Number), t=(q.get('look')||'-4,0,8').split(',').map(Number);
  cam.position.set(...p); cam.lookAt(new THREE.Vector3(...t));
  draw();
  // 標高→画面の座標を外から聞けるようにする(赤丸の位置決め用)
  const project = (lon, lat) => {
    const [lon0,lat0,lon1,lat1] = meta.bbox || [139.45,35.48,140.05,36.05];
    const merc = la => Math.log(Math.tan(Math.PI/4 + la*Math.PI/360));
    const fx = (lon-lon0)/(lon1-lon0), fz = (merc(lat1)-merc(lat))/(merc(lat1)-merc(lat0));
    const v = new THREE.Vector3(-sizeX/2+fx*sizeX, 0, -sizeZ/2+fz*sizeZ).project(cam);
    return [(v.x+1)/2*W, (1-v.y)/2*H];
  };
  const setRaise = (r) => { if (!addIn || r === undefined || Math.abs(r - raise) < 1e-5) return; raise = r;
    for (let i=0;i<pos.count;i++){ const a = addIn[i]*r; const hh = comb(dem[i], a); hAttr[i]=hh; aAttr[i]=a; pos.setY(i, yOf(hh)); }
    pos.needsUpdate = true; geo.attributes.hgt.needsUpdate = true; geo.attributes.addh.needsUpdate = true; geo.computeVertexNormals();
    if (outerUpd) outerUpd(r); };
  const frame = (lv, p, t, tm, wp, gr, rs, sn) => { setRaise(rs); if (sn !== undefined) mat.uniforms.snow.value = sn; if (bmat && gr!==undefined) bmat.uniforms.grow.value = gr; mat.uniforms.level.value = lv; mat.uniforms.wipe.value = (wp===undefined?-1:wp); mat.uniforms.time.value = tm||0; sky.position.copy(cam.position); cam.position.set(...p); cam.lookAt(new THREE.Vector3(...t)); draw(); };
  
  return { frame, project, cam };
}
