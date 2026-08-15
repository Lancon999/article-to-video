import {interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {createSubtitlePhrases} from '../utils/scene-v2.js';

const styles = {
  modern: {background: 'rgba(8,8,12,.78)', color: '#fff', border: '1px solid #ffffff18'},
  minimal: {background: 'transparent', color: '#fff', border: 'none'},
  bold: {background: '#f8fafc', color: '#09090b', border: 'none'},
  news: {background: '#18181b', color: '#fff', border: '1px solid #8b5cf680'},
  karaoke: {background: 'rgba(8,8,12,.76)', color: '#fff', border: '1px solid #ffffff20'},
};

export function SubtitleLayer({scene, settings}) {
  const frame = useCurrentFrame(); const {fps} = useVideoConfig();
  if (settings?.enabled === false) return null;
  const time = frame / fps;
  const phrases = scene.subtitles?.length ? scene.subtitles : createSubtitlePhrases(scene.narration, scene.narrationDuration || scene.duration);
  const active = phrases.find((phrase) => time >= phrase.start && time < phrase.end) || phrases.at(-1);
  if (!active) return null;
  const startFrame = Math.round(active.start * fps); const entrance = spring({frame: frame - startFrame, fps, config: {damping: 20, stiffness: 140}});
  const activeWords = active.text.split(/\s+/u); const phraseProgress = Math.max(0, Math.min(.999, (time - active.start) / Math.max(.1, active.end - active.start))); const activeWord = Math.floor(phraseProgress * activeWords.length);
  const opacity = interpolate(entrance, [0, 1], [0, 1]); const style = styles[settings?.style || scene.subtitleStyle] || styles.modern;
  return <div className="remotion-subtitle" style={{position: 'absolute', zIndex: 40, left: 92, right: 92, bottom: 110, display: 'flex', justifyContent: 'center', pointerEvents: 'none'}}><div style={{...style, maxWidth: 900, padding: '14px 24px 17px', borderRadius: 18, fontFamily: '"Segoe UI",Arial,sans-serif', fontSize: 42, lineHeight: 1.22, fontWeight: 760, textAlign: 'center', textShadow: '0 3px 12px #000,0 0 3px #000', boxShadow: '0 12px 36px #0005', opacity, transform: `translateY(${(1 - entrance) * 12}px) scale(${.98 + entrance * .02})`}}>{settings?.style === 'karaoke' ? activeWords.map((word, index) => <span key={`${word}-${index}`} style={{color: index === activeWord ? '#c4b5fd' : '#fff', transform: index === activeWord ? 'scale(1.04)' : 'none', display: 'inline-block', marginRight: 10}}>{word}</span>) : active.text}</div></div>;
}
