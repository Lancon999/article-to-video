import {Lock} from 'lucide-react';
import {getSceneImage} from '../utils/media.js';

export function V2Timeline({scenes, selectedIndex, currentFrame, totalFrames, onSelect, onReorder}) {
  const totalDuration = scenes.reduce((sum, scene) => sum + Number(scene.duration || 4), 0) || 1;
  return <section className="v2-timeline"><div className="timeline-ruler"><span>DÒNG THỜI GIAN</span><small>{Math.round(totalDuration)} giây</small></div><div className="timeline-track" onDragOver={(event) => event.preventDefault()}>
    <i className="timeline-playhead" style={{left: `${Math.min(100, currentFrame / Math.max(1, totalFrames) * 100)}%`}}/>
    {scenes.map((scene, index) => <button draggable key={scene.id || index} className={`timeline-block ${index === selectedIndex ? 'active' : ''}`} style={{flexGrow: Math.max(2, Number(scene.duration || 4)), backgroundImage: getSceneImage(scene) ? `linear-gradient(#09090b44,#09090bdd),url("${getSceneImage(scene)}")` : undefined}} onClick={() => onSelect(index)} onDragStart={(event) => event.dataTransfer.setData('text/scene-index', String(index))} onDrop={(event) => {event.preventDefault(); onReorder(Number(event.dataTransfer.getData('text/scene-index')), index);}}><b>{scene.locked && <Lock size={9}/>} Cảnh {index + 1}</b><span>{Number(scene.duration).toFixed(1)}s</span></button>)}
  </div></section>;
}
