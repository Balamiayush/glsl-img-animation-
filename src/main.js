import "./style.css";
import * as THREE from "three";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

export default class Experience {
  constructor(options) {
    this.container = options.dom;
    if (!this.container) return;

    this.resizeBound = this.resize.bind(this);
    this.clock = new THREE.Clock();

    // Raw natural dimensions of your images for aspect ratio logic
    this.imageDimensions = [];

    // 1. Core Setups
    this.setupScene();
    this.setupCamera();
    this.setupRenderer();
    this.setupLights();

    this.textures = [];
    this.textureLoader = new THREE.TextureLoader();
  
    // 2. Content Creation
    this.addObjects();

    // 3. Resource Loading & Event Binding
    this.setupImages();
    this.setupScrollTrigger();

    window.addEventListener("resize", this.resizeBound);

    // Start loop
    this.tick();
  }

  setupScrollTrigger() {
    if (!this.material) return;

    this.scrollAnimation = gsap.to(this.material.uniforms.uProgress, {
      value: 1.0,
      ease: "none", 
      scrollTrigger: {
        trigger: this.container,
        start: "top top",        
        // end: "bottom bottom",     
        scrub: 1,                 
        invalidateOnRefresh: true,
        pin: true,                 
      },
    });
  }

  /**
   * Main Logic: Replicating object-fit: cover on the CPU side
   */
  fitImage() {
    if (!this.material || !this.imageDimensions[0]) return;

    // Use the dimensions of the active/primary image (index 0)
    const imageWidth = this.imageDimensions[0].width;
    const imageHeight = this.imageDimensions[0].height;

    const imageRatio = imageWidth / imageHeight;
    const meshSizesAspect = this.width / this.height; // Since the plane fills the screen

    let scaleWidth = 1;
    let scaleHeight = 1;

    if (imageRatio > meshSizesAspect) {
      scaleWidth = imageRatio / meshSizesAspect;
      scaleHeight = 1;
    } else if (imageRatio < meshSizesAspect) {
      scaleWidth = 1;
      scaleHeight = meshSizesAspect / imageRatio;
    }

    // Pass the scaling factors directly into the shader
    this.material.uniforms.uPlaneSizes.value.set(scaleWidth, scaleHeight);
  }

  setupImages() {
    const imgEls = document.querySelectorAll("#img-containers img");

    const loadTexture = (img, index) => {
      // Store real image dimensions for aspect mapping
      this.imageDimensions[index] = {
        width: img.naturalWidth,
        height: img.naturalHeight
      };

      const texture = this.textureLoader.load(img.src, () => {
        // Recalculate cover logic as soon as the image properties are fully read
        this.fitImage();
        this.renderer.render(this.scene, this.camera);
      });
      
      texture.colorSpace = THREE.SRGBColorSpace; 
      this.textures[index] = texture;

      if (index === 0 && this.material) this.material.uniforms.uTextureA.value = texture;
      if (index === 1 && this.material) this.material.uniforms.uTextureB.value = texture;
    };

    imgEls.forEach((img, index) => {
      if (img.complete && img.naturalWidth !== 0) {
        loadTexture(img, index);
      } else {
        img.addEventListener("load", () => loadTexture(img, index));
      }
    });
  }

  setupScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0a0a);
  }

  setupCamera() {
    this.width = this.container.offsetWidth || window.innerWidth;
    this.height = this.container.offsetHeight || window.innerHeight;

    const frustumSize = 1;
    const aspect = this.width / this.height;

    this.camera = new THREE.OrthographicCamera(
      (frustumSize * aspect) / -2,
      (frustumSize * aspect) / 2,
      frustumSize / 2,
      frustumSize / -2,
      0.1,
      100
    );
    this.camera.position.set(0, 0, 2);
  }

  setupRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    const images = this.container.querySelectorAll('img');
    images.forEach(img => img.style.display = 'none'); 
    this.container.appendChild(this.renderer.domElement);
  }

  setupLights() {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    this.scene.add(ambientLight);
  }

  resize() {
    this.width = this.container.offsetWidth || window.innerWidth;
    this.height = this.container.offsetHeight || window.innerHeight;

    const frustumSize = 1; 
    const aspect = this.width / this.height;

    this.camera.left = (frustumSize * aspect) / -2;
    this.camera.right = (frustumSize * aspect) / 2;
    this.camera.top = frustumSize / 2;
    this.camera.bottom = frustumSize / -2;

    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // Re-calculate image ratios on screen resize
    this.fitImage();
  }

  addObjects() {
    this.geometry = new THREE.PlaneGeometry(2, 2, 1, 1);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uTextureA: { value: new THREE.Texture() },
        uTextureB: { value: new THREE.Texture() },
        uProgress: { value: 0.0 },
        // New uniforms handling the aspect ratio matching
        uPlaneSizes: { value: new THREE.Vector2(1, 1) },
        uImagePosition: { value: new THREE.Vector2(0, 0) }
      },
      vertexShader: `
        varying vec2 vUv;
        uniform vec2 uImagePosition;
        uniform vec2 uPlaneSizes;

        void main() {
          // Adjust UVs mapping to preserve aspect ratios relative to plane dimensions
          vUv = uImagePosition + 0.5 + (uv - 0.5) / uPlaneSizes;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D uTextureA;
        uniform sampler2D uTextureB;
        uniform float uProgress;
        uniform float uTime;

        vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }

        float snoise(vec2 v){
          const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
          vec2 i  = floor(v + dot(v, C.yy) );
          vec2 x0 = v -   i + dot(i, C.xx);
          vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
          vec4 x12 = x0.xyxy + C.xxzz;
          x12.xy -= i1;
          i = mod(i, 289.0);
          vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 )) + i.x + vec3(0.0, i1.x, 1.0 ));
          vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
          m = m*m ; m = m*m ;
          vec3 x = 2.0 * fract(p * C.www) - 1.0;
          vec3 h = abs(x) - 0.5;
          vec3 ox = floor(x + 0.5);
          vec3 a0 = x - ox;
          m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
          vec3 g;
          g.x  = a0.x  * x0.x  + h.x  * x0.y;
          g.yz = a0.yz * x12.xz + h.yz * x12.yw;
          return 130.0 * dot(m, g);
        }

        void main() {
          vec2 uv = vUv;
          vec2 dir = normalize(vec2(0.0, 0.1));
          
          float noiseIntensity = 0.20;
          float n = snoise(uv * 5.0) * noiseIntensity;
          
          float gradient = dot(uv - 0.5, dir) + 0.5;
          float localGradient = (gradient + n);
          
          float edge = 0.0;
          float sweep = uProgress * (1.0 + (edge + noiseIntensity) * 2.0) - (edge + noiseIntensity);
          
          float mixer = smoothstep(localGradient - edge, localGradient + edge, sweep);

          // Ripple calculations use corrected UV dimensions
          float ripple = (uProgress * 3.1415926) * 0.04;
          vec2 uvA = uv - dir * ripple;
          vec2 uvB = uv + dir * ripple;

          vec4 colorA = texture2D(uTextureA, uvA);
          vec4 colorB = texture2D(uTextureB, uvB);

          gl_FragColor = mix(colorA, colorB, mixer);
        }
      `,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.scene.add(this.mesh);
  }

  update(elapsedTime) {
    if (this.material) {
      this.material.uniforms.uTime.value = elapsedTime;
    }
  }

  tick() {
    const elapsedTime = this.clock.getElapsedTime();
    this.update(elapsedTime);
    this.renderer.render(this.scene, this.camera);
    this.animationFrameId = requestAnimationFrame(this.tick.bind(this));
  }

  dispose() {
    cancelAnimationFrame(this.animationFrameId);
    window.removeEventListener("resize", this.resizeBound);

    if (this.scrollAnimation && this.scrollAnimation.scrollTrigger) {
      this.scrollAnimation.scrollTrigger.kill();
      this.scrollAnimation.kill();
    }

    this.geometry.dispose();
    this.material.dispose();

    if (this.textures) {
      this.textures.forEach((tex) => tex.dispose());
    }
    this.renderer.dispose();
  }
}

new Experience({ dom: document.getElementById("img-containers") });