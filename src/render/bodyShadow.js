// 不规则天体的局部日照。仅绘制当前近景的同一份网格，避免日心大坐标使
// 公里级彗核的阴影失去精度。相机绕行时复用深度，太阳方向变化才重绘。
import * as THREE from 'three';

const SIDE = 1536;

export function shadowUniforms() {
  return {
    uLightMatrix: { value: new THREE.Matrix4() },
    uShadowDepth: { value: null },
    uCast: { value: 0 }
  };
}

export class BodyShadow {
  constructor(renderer) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(SIDE,SIDE,{
      depthTexture: new THREE.DepthTexture(SIDE,SIDE,THREE.UnsignedIntType)
    });
    this.camera = new THREE.OrthographicCamera(-1.8,1.8,1.8,-1.8,.5,6.5);
    this.rotation = new THREE.Quaternion();
    this.sun = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    renderer.domElement.addEventListener('webglcontextrestored', () => { this.last = null; });
  }

  update(rec) {
    const { renderer, camera, target } = this;
    const { mesh, mat } = rec;
    const u = mat.uniforms;
    mesh.getWorldQuaternion(this.rotation);
    this.sun.copy(u.uSunDir.value).applyQuaternion(this.rotation.invert());
    const relief = u.uRelief?.value;
    if (this.last === rec && this.direction.distanceToSquared(this.sun)<1e-8 && this.relief === relief) return;

    // 共享含有轮廓置换的顶点程序。投影空间以天体平均半径为单位。
    rec.caster ??= new THREE.Mesh(mesh.geometry,new THREE.ShaderMaterial({
      name: 'BodyDepth', uniforms: u, defines: mat.defines,
      vertexShader: mat.vertexShader,
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
      // 存背面深度。向阳坡不会与自己写出的前表面相交，避开自阴影条纹。
      side: THREE.BackSide, colorWrite: false
    }));
    camera.position.copy(this.sun).multiplyScalar(3.5);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    u.uLightMatrix.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(target);
      renderer.render(rec.caster,camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
    u.uShadowDepth.value = target.depthTexture;
    this.last = rec;
    this.direction.copy(this.sun);
    this.relief = relief;
  }
}
