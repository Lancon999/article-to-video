import {AbsoluteFill, Html5Audio, Img, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {FPS, TRANSITION_FRAMES, getSceneStarts, getVideoDuration, sceneFrames} from './timeline.js';
import {getSceneImage} from '../utils/media.js';
import {resolveSceneLayout} from './layout-utils.js';
import {EXTENDED_LAYOUTS} from './extended-layouts.jsx';
import {SubtitleLayer} from './SubtitleLayer.jsx';
import {normalizeScene} from '../utils/scene-v2.js';

export {FPS};
const ACCENT = '#8b5cf6';
const SAFE_X = 76;

const headlineSize = (text = '', context = 'content') => {
  const length = text.length;
  if (context === 'cover') return length <= 45 ? 84 : length <= 70 ? 72 : length <= 100 ? 61 : length <= 135 ? 52 : 44;
  return length <= 45 ? 72 : length <= 70 ? 64 : length <= 100 ? 56 : length <= 135 ? 49 : 43;
};

const bodySize = (text = '') => text.length < 110 ? 38 : text.length < 190 ? 33 : text.length < 270 ? 28 : 24;

function AnimatedImage({src, index, scene = {}, mode = 'cover', radius = 0}) {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const progress = interpolate(frame, [0, durationInFrames], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const mediaOpacity = interpolate(frame - Number(scene.mediaStartFrame || 0), [0, 8], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const direction = index % 2 === 0 ? 1 : -1;
  const intensity = Number.isFinite(Number(scene.motionIntensity)) ? Number(scene.motionIntensity) : .6;
  const baseZoom = Math.min(1.5, Math.max(1, Number(scene.zoom) || 1));
  const scale = baseZoom * (1.03 + progress * .07 * intensity);
  const translateX = direction * interpolate(progress, [0, 1], [-9, 9]);
  const translateY = interpolate(progress, [0, 1], [5, -5]);
  if (!src) return <MinimalBackdrop index={index}/>;
  const position = scene.imagePosition || `${Number(scene.focusX ?? 50)}% ${Number(scene.focusY ?? 50)}%`;
  if (mode === 'contain' || scene.imageFit === 'contain') return <AbsoluteFill style={{overflow: 'hidden', borderRadius: radius}}>
    <Img src={src} style={{position: 'absolute', inset: -35, width: 'calc(100% + 70px)', height: 'calc(100% + 70px)', objectFit: 'cover', objectPosition: position, filter: 'blur(35px)', opacity: .48, transform: 'scale(1.12)'}}/>
    <Img src={src} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', objectPosition: position, transform: `scale(${1 + progress * .025 * intensity}) translateX(${translateX * .15}px)`, filter: 'drop-shadow(0 20px 45px #0009)'}}/>
  </AbsoluteFill>;
  return <Img src={src} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: position, borderRadius: radius, opacity: mediaOpacity, transform: `scale(${scale}) translate(${translateX * intensity}px,${translateY * intensity}px)`}}/>;
}

function MinimalBackdrop({index}) {
  const frame = useCurrentFrame();
  const drift = interpolate(frame, [0, 180], [0, index % 2 ? 24 : -24], {extrapolateRight: 'extend'});
  return <AbsoluteFill style={{background: 'linear-gradient(145deg,#18151f 0%,#0a0a0d 58%,#111827 100%)'}}><div style={{position: 'absolute', width: 700, height: 700, borderRadius: '50%', background: 'radial-gradient(circle,#7c3aed26,transparent 68%)', top: -250, right: -230, transform: `translateX(${drift}px)`}}/><div style={{position: 'absolute', inset: 0, opacity: .13, backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '96px 96px', maskImage: 'linear-gradient(to bottom,black,transparent 80%)'}}/></AbsoluteFill>;
}

function SceneChrome({article, index, total, light = false}) {
  return <div style={{position: 'absolute', zIndex: 5, left: SAFE_X, right: SAFE_X, top: 104, display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: light ? '#f8fafc' : '#e4e4e7', fontFamily: '"Segoe UI",Arial,sans-serif', textShadow: light ? '0 2px 18px #000' : 'none'}}>
    <span style={{fontSize: 20, fontWeight: 700, letterSpacing: .5}}>{article.source || 'Article2Video'}</span>
    <span style={{fontSize: 18, color: light ? '#e4e4e7' : '#71717a', fontVariantNumeric: 'tabular-nums'}}>{String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</span>
  </div>;
}

function TextBlock({scene, context = 'content', light = true}) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const headlineIn = spring({frame: frame - 4, fps, config: {damping: 20, stiffness: 88, mass: .85}});
  const bodyIn = interpolate(frame, [5, 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const headline = scene.headline || '';
  const body = scene.text || '';
  return <div style={{fontFamily: '"Segoe UI",Arial,sans-serif', color: light ? '#fff' : '#f4f4f5'}}>
    <div style={{width: 70, height: 7, borderRadius: 10, background: ACCENT, marginBottom: 28, opacity: headlineIn, transform: `scaleX(${headlineIn})`, transformOrigin: 'left'}}/>
    <div style={{fontSize: headlineSize(headline, context), lineHeight: 1.08, letterSpacing: -1.8, fontWeight: 780, textShadow: light ? '0 3px 28px #000b' : 'none', opacity: headlineIn, transform: `translateY(${(1 - headlineIn) * 48}px)`}}>{headline}</div>
    {body && <div style={{fontSize: context === 'cover' ? 31 : bodySize(body), lineHeight: 1.38, fontWeight: 450, color: light ? 'rgba(255,255,255,.88)' : '#d4d4d8', marginTop: 28, textShadow: light ? '0 2px 18px #000c' : 'none', opacity: bodyIn, transform: `translateY(${(1 - bodyIn) * 18}px)`, maxWidth: 890}}>{body}</div>}
  </div>;
}

function Cover({scene, article, index, total}) {
  const frame = useCurrentFrame();
  const sourceIn = interpolate(frame, [2, 18], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return <AbsoluteFill style={{background: '#09090b', overflow: 'hidden'}}>
    <AnimatedImage src={getSceneImage(scene)} index={index}/>
    <AbsoluteFill style={{background: 'linear-gradient(180deg,rgba(5,5,8,.28) 0%,rgba(5,5,8,.08) 28%,rgba(5,5,8,.54) 60%,rgba(5,5,8,.98) 100%)'}}/>
    <SceneChrome article={article} index={index} total={total} light/>
    <div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, bottom: 205, opacity: .99, transform: `translateY(${(1 - sourceIn) * 10}px)`}}><TextBlock scene={scene} context="cover"/></div>
  </AbsoluteFill>;
}

function Overlay({scene, article, index, total}) {
  return <AbsoluteFill style={{background: '#09090b', overflow: 'hidden'}}><AnimatedImage src={getSceneImage(scene)} index={index}/><AbsoluteFill style={{background: 'linear-gradient(180deg,rgba(6,6,9,.26),rgba(6,6,9,.12) 32%,rgba(6,6,9,.62) 61%,rgba(6,6,9,.98) 100%)'}}/><SceneChrome article={article} index={index} total={total} light/><div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, bottom: 205}}><TextBlock scene={scene}/></div></AbsoluteFill>;
}

function Split({scene, article, index, total}) {
  return <AbsoluteFill style={{background: '#0d0d10', color: '#fff', overflow: 'hidden'}}><div style={{position: 'absolute', left: 34, right: 34, top: 34, height: 1010, borderRadius: 34, overflow: 'hidden'}}><AnimatedImage src={getSceneImage(scene)} index={index}/><AbsoluteFill style={{background: 'linear-gradient(180deg,#0002,#0000 60%,#0007)'}}/></div><SceneChrome article={article} index={index} total={total} light/><div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, top: 1115, bottom: 185}}><TextBlock scene={scene} light={false}/></div></AbsoluteFill>;
}

function Editorial({scene, article, index, total}) {
  const frame = useCurrentFrame();
  const imageIn = spring({frame, fps: FPS, config: {damping: 22, stiffness: 78}});
  return <AbsoluteFill style={{background: '#0b0b0e', color: '#fff', overflow: 'hidden'}}><MinimalBackdrop index={index}/><SceneChrome article={article} index={index} total={total}/><div style={{position: 'absolute', left: 70, right: 70, top: 185, height: 850, borderRadius: 28, overflow: 'hidden', opacity: imageIn, transform: `translateY(${(1 - imageIn) * 35}px)`}}><AnimatedImage src={getSceneImage(scene)} index={index} mode="contain" radius={28}/></div><div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, top: 1080, bottom: 185}}><TextBlock scene={scene} light={false}/></div></AbsoluteFill>;
}

function Minimal({scene, article, index, total}) {
  return <AbsoluteFill style={{background: '#09090b', overflow: 'hidden'}}><MinimalBackdrop index={index}/><SceneChrome article={article} index={index} total={total}/><div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, top: 420}}><div style={{fontFamily: 'Georgia,serif', fontSize: 150, lineHeight: .6, color: '#8b5cf640', marginBottom: 50}}>&ldquo;</div><TextBlock scene={scene} light={false}/></div></AbsoluteFill>;
}

function Outro({scene, article, index, total}) {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const settle = interpolate(frame, [0, durationInFrames - 1], [1, .94]);
  return <AbsoluteFill style={{background: '#09090b', overflow: 'hidden'}}><AnimatedImage src={getSceneImage(scene)} index={index}/><AbsoluteFill style={{background: 'rgba(8,8,12,.78)', backdropFilter: 'blur(8px)'}}/><SceneChrome article={article} index={index} total={total} light/><div style={{position: 'absolute', left: SAFE_X, right: SAFE_X, top: 560, textAlign: 'center', transform: `scale(${settle})`}}><div style={{width: 62, height: 7, borderRadius: 7, background: ACCENT, margin: '0 auto 40px'}}/><div style={{fontFamily: '"Segoe UI",Arial,sans-serif', color: '#fff', fontSize: headlineSize(scene.headline), lineHeight: 1.1, fontWeight: 780}}>{scene.headline}</div><div style={{fontFamily: '"Segoe UI",Arial,sans-serif', color: 'rgba(255,255,255,.86)', fontSize: 34, lineHeight: 1.35, marginTop: 35}}>{scene.text}</div><div style={{fontFamily: '"Segoe UI",Arial,sans-serif', color: '#a78bfa', fontSize: 21, marginTop: 55}}>{article.source}</div></div></AbsoluteFill>;
}

function Scene({scene, index, article, total, subtitleSettings}) {
  const frame = useCurrentFrame();
  const {durationInFrames, fps} = useVideoConfig();
  const edgeOpacity = interpolate(frame, [0, TRANSITION_FRAMES, durationInFrames - TRANSITION_FRAMES, durationInFrames], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const normalized = normalizeScene(scene, index);
  const sceneTime = frame / fps;
  const activeMedia = normalized.media.find((media) => sceneTime >= Number(media.start || 0) && sceneTime < Number(media.start || 0) + Number(media.duration || normalized.duration)) || normalized.media.at(-1);
  const displayScene = activeMedia ? {...normalized, userSelectedImageUrl: activeMedia.url, imageUrl: activeMedia.url, imageFit: activeMedia.fit || normalized.imageFit, focusX: activeMedia.focusX ?? normalized.focusX, focusY: activeMedia.focusY ?? normalized.focusY, zoom: activeMedia.zoom ?? normalized.zoom, mediaStartFrame: Math.round(Number(activeMedia.start || 0) * fps)} : normalized;
  const layout = resolveSceneLayout(displayScene, index);
  const Component = {cover: Cover, overlay: Overlay, split: Split, editorial: Editorial, minimal: Minimal, outro: Outro, ...EXTENDED_LAYOUTS}[layout] || Overlay;
  const transition = normalized.transition === 'auto' ? 'crossfade' : normalized.transition;
  const transform = transition === 'slide' ? `translateX(${(1 - edgeOpacity) * 28}px)` : transition === 'zoom' ? `scale(${.98 + edgeOpacity * .02})` : 'none';
  return <AbsoluteFill style={{opacity: transition === 'none' ? 1 : edgeOpacity, transform}}><Component scene={displayScene} article={article} index={index} total={total}/><SubtitleLayer scene={normalized} settings={subtitleSettings}/></AbsoluteFill>;
}

function Soundtrack({scenes, audioSettings}) {
  const starts = getSceneStarts(scenes);
  const total = getVideoDuration(scenes);
  const voiceEnabled = audioSettings?.voiceEnabled !== false;
  const voiceVolume = Number(audioSettings?.voiceVolume ?? 1);
  const musicVolume = Number(audioSettings?.musicVolume ?? .14);
  const musicUrl = audioSettings?.musicUrl;
  return <>
    {voiceEnabled && scenes.map((scene, index) => scene.audio ? <Sequence key={`voice-${scene.id || index}`} from={starts[index]} durationInFrames={sceneFrames(scene)} premountFor={FPS}><Html5Audio src={scene.audio} volume={voiceVolume} name={`Giọng đọc tiếng Việt ${index + 1}`} pauseWhenBuffering/></Sequence> : null)}
    {musicUrl && <Html5Audio src={musicUrl} loop name="Nhạc nền" volume={(frame) => {
      const fade = interpolate(frame, [0, FPS, total - Math.round(FPS * 1.2), total], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
      const duck = voiceEnabled ? scenes.reduce((maximum, scene, index) => {
        const start = starts[index]; const end = start + Math.round((scene.narrationDuration || 0) * FPS);
        const attack = interpolate(frame, [start - 8, start], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
        const release = interpolate(frame, [end, end + 18], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
        return Math.max(maximum, Math.min(attack, release));
      }, 0) : 0;
      return musicVolume * fade * (1 - duck * .42);
    }} pauseWhenBuffering/>}
  </>;
}

export function ArticleShort({scenes = [], article = {}, subtitleSettings = {enabled: true, style: 'modern'}, audioSettings = {voiceEnabled: true, voiceVolume: 1, musicUrl: null, musicVolume: .14}}) {
  const starts = getSceneStarts(scenes);
  return <AbsoluteFill style={{background: '#09090b'}}>{scenes.map((scene, index) => <Sequence key={scene.id || index} from={starts[index]} durationInFrames={sceneFrames(scene)} premountFor={FPS}><Scene scene={scene} index={index} article={article} total={scenes.length} subtitleSettings={subtitleSettings}/></Sequence>)}<Soundtrack scenes={scenes} audioSettings={audioSettings}/></AbsoluteFill>;
}
