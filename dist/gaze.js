const release = '0.10.22-rc.20250304';
let detector;
export async function prepare() {
  if (!detector) {
    const root = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + release;
    const {FaceLandmarker, FilesetResolver} = await import(root + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(root + '/wasm');
    detector = await FaceLandmarker.createFromOptions(files, {
      baseOptions: {modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'},
      runningMode:'IMAGE', numFaces:2
    });
  }
}
export function readEyes(video) {
  if (!detector || video.readyState < 2) return null;
  const face = detector.detect(video).faceLandmarks[0];
  return eyeFeatures(face);
}
export function facesIn(frame){
  return detector?.detect(frame).faceLandmarks || [];
}
export function eyeFeatures(face){
  if (!face || face.length < 478) return null;
  const eyes = [[33,133,159,145,468],[362,263,386,374,473]].map(([left,right,top,bottom,iris]) => {
    const eye = face[iris], start = face[left], end = face[right];
    const width = Math.hypot(end.x-start.x,end.y-start.y);
    const height = face[bottom].y-face[top].y;
    if (width < .012 || height / width < .075) return null;
    return [(eye.x-start.x)/width, (eye.y-(face[top].y+face[bottom].y)/2)/width];
  });
  if (eyes.some(eye => !eye)) return null;
  return [(eyes[0][0]+eyes[1][0])/2,(eyes[0][1]+eyes[1][1])/2];
}

export function fit(points) {
  const xMean = points.reduce((sum,p) => sum+p.eyes[0],0)/points.length;
  const yMean = points.reduce((sum,p) => sum+p.eyes[1],0)/points.length;
  const xs = points.map(p => p.eyes[0]-xMean);
  const ys = points.map(p => p.eyes[1]-yMean);
  const dot = (a,b) => a.reduce((sum,x,i) => sum+x*b[i],0);
  const xx = dot(xs,xs), yy = dot(ys,ys), xy = dot(xs,ys);
  const det = xx*yy-xy*xy;
  if (xx < .00004 || yy < .00004 || det < xx*yy*.06) throw Error('Örnekler birbirine çok yakın. Farklı karelere bakılan net kareler seç.');
  const fitAxis = axis => {
    const dest = points.map(p => p.target[axis]);
    const mean = dest.reduce((sum,value) => sum+value,0)/dest.length;
    const xProduct = dot(xs,dest), yProduct = dot(ys,dest);
    return [mean, (yy*xProduct-xy*yProduct)/det, (xx*yProduct-xy*xProduct)/det];
  };
  const coefficients = [fitAxis(0),fitAxis(1)];
  const predict = ([x,y]) => coefficients.map(([offset,a,b]) => offset+a*(x-xMean)+b*(y-yMean));
  const error = Math.sqrt(points.reduce((sum,p) => {
    const [x,y] = predict(p.eyes);
    return sum + (x-p.target[0])**2 + (y-p.target[1])**2;
  },0)/points.length);
  if (error > 1.8) throw Error('Kalibrasyon hatası yüksek. Gözlerin net göründüğü ve hedefi bildiğin karelerle tekrarla.');
  return predict;
}
