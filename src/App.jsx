import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Player} from '@remotion/player';
import {ArrowDown, ArrowDownToLine, ArrowUp, Check, ChevronLeft, Film, Globe2, Link2, LoaderCircle, Lock, Mic2, Music2, Pause, Play, Redo2, RefreshCw, RotateCcw, Sparkles, Trash2, Undo2, Unlock, Upload, WandSparkles, X} from 'lucide-react';
import {ArticleShort} from './remotion/ArticleShort.jsx';
import {FPS, TRANSITION_FRAMES, getSceneStarts, getVideoDuration} from './remotion/timeline.js';
import {getSceneImage} from './utils/media.js';
import {normalizeProject, normalizeScene, validateVideoProject} from './utils/scene-v2.js';
import {V2Timeline} from './components/V2Timeline.jsx';
import {analyzeVideoQuality, optimizeSceneQuality, optimizeVideoQuality} from './utils/video-quality.js';

const processingSteps = ['Đang tải bài viết', 'Đang phân tích nội dung', 'Đang viết lời dẫn', 'Đang tạo kịch bản cảnh', 'Đang chọn hình ảnh phù hợp', 'Đang tạo giọng đọc', 'Đang chuẩn bị video', 'Hoàn tất'];
const layoutOptions = [
  {value: 'auto', label: 'Tự động', symbol: '◇'},
  {value: 'overlay', label: 'Phủ ảnh', symbol: '▣'},
  {value: 'split', label: 'Chia đôi', symbol: '▤'},
  {value: 'editorial', label: 'Tạp chí', symbol: '▥'},
  {value: 'minimal', label: 'Tối giản', symbol: '□'},
  {value: 'portrait', label: 'Chân dung', symbol: '▯'},
  {value: 'cinematic', label: 'Điện ảnh', symbol: '▬'},
  {value: 'card', label: 'Thẻ nội dung', symbol: '▢'},
  {value: 'focus', label: 'Tập trung', symbol: '◎'},
  {value: 'stat', label: 'Số liệu', symbol: '#'},
  {value: 'quote', label: 'Trích dẫn', symbol: '“'},
  {value: 'duo', label: 'Hai khung', symbol: '▦'},
  {value: 'topText', label: 'Chữ phía trên', symbol: '▔'},
  {value: 'bottomCard', label: 'Thẻ phía dưới', symbol: '▂'},
];

const stageText = (stage = '') => {
  const value = String(stage);
  const translations = [
    [/Fetching article/i, 'Đang tải bài viết'], [/Extracting content/i, 'Đang lấy nội dung'], [/Understanding story/i, 'Đang phân tích nội dung'],
    [/Processing images/i, 'Đang xử lý hình ảnh'], [/Writing narration/i, 'Đang viết lời dẫn'], [/Planning scenes/i, 'Đang tạo kịch bản cảnh'],
    [/Matching visuals/i, 'Đang chọn hình ảnh phù hợp'], [/Generating Nam Minh voice/i, 'Đang tạo giọng đọc Nam Minh'], [/Generating voice|TTS engine|Normalizing Nam Minh narration/i, 'Đang tạo giọng đọc'], [/Installing edge-tts/i, 'Đang chuẩn bị bộ giọng đọc'],
    [/Preparing preview|Preparing video/i, 'Đang chuẩn bị video'], [/Preparing video|Loading composition|Rendering frames|Rendering video/i, 'Đang xuất video'],
    [/Nam Minh voice-over ready/i, 'Đã tạo giọng đọc'], [/Ready/i, 'Hoàn tất'], [/Video rendering failed/i, 'Xuất video thất bại'], [/Generation failed/i, 'Tạo video thất bại'],
  ];
  return translations.find(([pattern]) => pattern.test(value))?.[1] || value;
};

const errorText = (message = '') => {
  const value = String(message);
  if (/^(Không|Tạo|Xuất|Đường dẫn|Vui lòng|Trang web|Đã xảy ra)/u.test(value)) return value;
  const translations = [
    [/valid HTTP|valid URL|Invalid URL/i, 'Vui lòng nhập một đường dẫn HTTP hoặc HTTPS hợp lệ.'], [/Could not fetch/i, 'Không thể tải nội dung bài viết này.'],
    [/blocks automatic extraction|blocked/i, 'Trang web này đang chặn việc lấy nội dung tự động.'], [/No usable article content|article content/i, 'Không tìm thấy nội dung bài viết phù hợp.'],
    [/download article images/i, 'Không thể tải hình ảnh của bài viết.'], [/Voice generation failed|voice.*failed/i, 'Tạo giọng đọc thất bại.'],
    [/Video rendering failed|render.*failed/i, 'Xuất video thất bại.'], [/rebuild the story|narration script/i, 'Không thể tạo lại kịch bản và lời dẫn.'],
  ];
  return translations.find(([pattern]) => pattern.test(value))?.[1] || 'Đã xảy ra lỗi. Vui lòng thử lại.';
};

async function api(endpoint, options) {
  const response = await fetch(endpoint, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errorText(result.error));
  return result;
}

const formatTime = (frames) => {
  const seconds = Math.max(0, Math.floor(frames / FPS));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export default function App() {
  const [url, setUrl] = useState('');
  const [data, setData] = useState(() => {
    try {
      const restored = JSON.parse(localStorage.getItem('article2video-v2-project'));
      if (!restored) return null;
      return normalizeProject({
        ...restored,
        projectId: restored.projectId || restored.id || crypto.randomUUID(),
        name: restored.name || restored.article?.title || 'Dự án chưa đặt tên',
      });
    } catch {
      return null;
    }
  });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationStage, setGenerationStage] = useState('Đang tải bài viết');
  const [error, setError] = useState('');
  const [renderJob, setRenderJob] = useState(null);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [musicLoading, setMusicLoading] = useState(false);
  const [scriptLoading, setScriptLoading] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [imagePicker, setImagePicker] = useState(null);
  const [isDirty, setIsDirty] = useState(false);
  const [storyScriptDirty, setStoryScriptDirty] = useState(false);
  const [rebuildLoading, setRebuildLoading] = useState(false);
  const [rebuildStage, setRebuildStage] = useState('');
  const [rebuildSuccess, setRebuildSuccess] = useState(false);
  const [videoVersion, setVideoVersion] = useState(1);
  const [saveStatus, setSaveStatus] = useState(data ? 'Đã khôi phục dự án gần nhất' : '');
  const [preflight, setPreflight] = useState(null);
  const [recentProjects, setRecentProjects] = useState([]);
  const [diagnostics, setDiagnostics] = useState(null);
  const [toast, setToast] = useState(null);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const playerRef = useRef(null);
  const appliedStoryScriptRef = useRef('');
  const duration = useMemo(() => getVideoDuration(data?.scenes), [data?.scenes]);
  const sceneStarts = useMemo(() => getSceneStarts(data?.scenes || []), [data?.scenes]);
  const selectedScene = data?.scenes[selectedIndex];
  const storyWordCount = useMemo(() => (data?.storyScript?.trim().match(/[\p{L}\p{N}]+/gu) || []).length, [data?.storyScript]);
  const qualityReport = useMemo(() => data ? analyzeVideoQuality(data) : null, [data]);
  const currentStoryScript = data?.storyScript || '';

  const markDirty = () => {
    if (data) {
      const snapshot = JSON.stringify(data);
      if (undoStackRef.current.at(-1) !== snapshot) undoStackRef.current = [...undoStackRef.current.slice(-39), snapshot];
      redoStackRef.current = [];
    }
    setIsDirty(true);
    setRebuildSuccess(false);
    setRenderJob(null);
  };

  const applyHistory = (direction) => {
    const source = direction === 'undo' ? undoStackRef : redoStackRef;
    const target = direction === 'undo' ? redoStackRef : undoStackRef;
    const snapshot = source.current.pop();
    if (!snapshot || !data) return;
    target.current.push(JSON.stringify(data));
    setData(normalizeProject(JSON.parse(snapshot))); setIsDirty(true); setRenderJob(null); setRebuildSuccess(false);
  };

  useEffect(() => {
    const jobId = renderJob?.jobId;
    if (!jobId) return undefined;
    let cancelled = false;
    const poll = async () => {
      while (!cancelled) {
        try {
          const job = await api(`/api/render/${jobId}`);
          if (cancelled) return;
          setRenderJob(job);
          if (job.status === 'failed') setError(errorText(job.error));
          if (['complete', 'failed'].includes(job.status)) return;
        } catch (err) {
          if (!cancelled) setError(err.message);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    };
    void poll();
    return () => { cancelled = true; };
  }, [renderJob?.jobId]);

  useEffect(() => {
    void api('/api/projects').then((result) => setRecentProjects(result.projects || [])).catch(() => setRecentProjects([]));
    void api('/api/diagnostics').then(setDiagnostics).catch(() => setDiagnostics({status: 'error'}));
  }, []);

  useEffect(() => {
    if (!currentStoryScript || !appliedStoryScriptRef.current || currentStoryScript === appliedStoryScriptRef.current) return;
    setStoryScriptDirty(true);
    setIsDirty(true);
    setRebuildSuccess(false);
    setRenderJob(null);
  }, [currentStoryScript]);

  useEffect(() => {
    if (!data) return undefined;
    setSaveStatus('Đang lưu...');
    const timer = setTimeout(() => {
      try {
        localStorage.setItem('article2video-v2-project', JSON.stringify(data));
        const endpoint = data.projectId ? `/api/projects/${data.projectId}` : '/api/projects';
        void api(endpoint, {method: data.projectId ? 'PUT' : 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}).then((saved) => {
          setSaveStatus('Đã lưu dự án');
          setRecentProjects((items) => [saved, ...items.filter((item) => item.id !== saved.id)].slice(0, 30));
        }).catch(() => setSaveStatus('Lưu trên máy thất bại'));
      }
      catch { setSaveStatus('Không thể tự lưu'); }
    }, 700);
    return () => clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (!event.ctrlKey) return;
      if (event.key.toLowerCase() === 'z') { event.preventDefault(); applyHistory(event.shiftKey ? 'redo' : 'undo'); }
      if (event.key.toLowerCase() === 'y') { event.preventDefault(); applyHistory('redo'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleFrame = useCallback(({frame}) => {
    if (frame % 3 === 0 || frame === 0) setCurrentFrame(frame);
  }, []);

  async function generate(event) {
    event.preventDefault();
    setError(''); setData(null); setRenderJob(null); setStep(0); setGenerationProgress(0); setGenerationStage('Đang tải bài viết'); setSelectedIndex(0);
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Vui lòng nhập một đường dẫn HTTP hoặc HTTPS hợp lệ.');
      setLoading(true);
      const started = await api('/api/generate', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({url})});
      let job;
      do {
        await new Promise((resolve) => setTimeout(resolve, 700));
        job = await api(`/api/generate/${started.jobId}`);
        setGenerationProgress(job.progress || 0);
        setGenerationStage(stageText(job.stage || 'Preparing preview'));
        const normalizedStage = String(job.stage || '').toLocaleLowerCase();
        const translatedStage = stageText(job.stage);
        const matched = processingSteps.findIndex((label) => translatedStage.includes(label.replace(/^Đang\s+/u, '').split(' ')[0]) || (label.includes('giọng đọc') && normalizedStage.includes('voice')));
        if (matched >= 0) setStep(matched);
      } while (job.status === 'running');
      if (job.status === 'failed') throw new Error(errorText(job.error));
      setStep(processingSteps.length - 1); setGenerationProgress(100); setGenerationStage('Hoàn tất');
      const normalizedResult = normalizeProject({...job.result, projectId: crypto.randomUUID(), name: job.result.article?.title || 'Dự án mới', articleUrl: url});
      appliedStoryScriptRef.current = normalizedResult.storyScript || '';
      setData(normalizedResult); setIsDirty(false); setStoryScriptDirty(false); setVideoVersion(1);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  function resetProject() {
    playerRef.current?.pause();
    appliedStoryScriptRef.current = '';
    localStorage.removeItem('article2video-v2-project'); undoStackRef.current = []; redoStackRef.current = [];
    setData(null); setUrl(''); setError(''); setRenderJob(null); setCurrentFrame(0); setPlaying(false); setSelectedIndex(0); setIsDirty(false); setStoryScriptDirty(false); setVideoVersion(1);
  }

  function notify(message, type = 'success') {
    setToast({message, type});
    window.setTimeout(() => setToast(null), 2800);
  }

  async function openProject(id) {
    try { const project = normalizeProject(await api(`/api/projects/${id}`)); setData(project); setSelectedIndex(0); setVideoVersion(Number(project.videoVersion) || 1); appliedStoryScriptRef.current = project.storyScript || ''; setIsDirty(false); notify('Đã mở dự án'); }
    catch (err) { setError(err.message); }
  }

  async function duplicateProject(id) {
    try { const project = await api(`/api/projects/${id}/duplicate`, {method: 'POST'}); setRecentProjects((items) => [project, ...items]); notify('Đã nhân bản dự án'); }
    catch (err) { setError(err.message); }
  }

  async function removeProject(id) {
    if (!window.confirm('Bạn có chắc muốn xóa dự án này?')) return;
    try { await api(`/api/projects/${id}`, {method: 'DELETE'}); setRecentProjects((items) => items.filter((item) => item.id !== id)); notify('Đã xóa dự án'); }
    catch (err) { setError(err.message); }
  }

  function exportProjectFile() {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'}); const href = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = href; link.download = 'article2video-project.json'; link.click(); URL.revokeObjectURL(href); notify('Đã xuất tệp dự án');
  }

  async function importProjectFile(event) {
    const file = event.target.files?.[0]; if (!file) return;
    try { const parsed = JSON.parse(await file.text()); if (!parsed.article || !Array.isArray(parsed.scenes)) throw new Error('Tệp dự án không hợp lệ.'); const project = normalizeProject({...parsed, projectId: crypto.randomUUID(), id: undefined, name: `${parsed.name || parsed.article.title} — Đã nhập`}); setData(project); setIsDirty(true); notify('Đã nhập dự án'); }
    catch (err) { setError(err.message); }
    finally { event.target.value = ''; }
  }

  async function saveSnapshot() {
    if (!data?.projectId) return;
    try { await api(`/api/projects/${data.projectId}?snapshot=1`, {method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}); }
    catch { /* auto-save remains available */ }
  }

  async function restorePreviousSnapshot() {
    try { const result = await api(`/api/projects/${data.projectId}/snapshots`); const latest = result.snapshots?.[0]; if (!latest) return notify('Chưa có phiên bản trước', 'warning'); const restored = normalizeProject(await api(`/api/projects/${data.projectId}/snapshots/${latest.id}/restore`, {method: 'POST'})); setData(restored); setVideoVersion((value) => value + 1); notify('Đã khôi phục phiên bản trước'); }
    catch (err) { setError(err.message); }
  }

  function updateSelected(changes, invalidateVoice = false) {
    setData((current) => ({...current, scenes: current.scenes.map((scene, index) => {
      if (index !== selectedIndex) return scene;
      const updated = {...scene, ...changes};
      return invalidateVoice && Object.prototype.hasOwnProperty.call(changes, 'narration') ? {...updated, audio: null, narrationDuration: null} : updated;
    })}));
    markDirty();
  }

  function updateAudioSettings(changes) {
    setData((current) => ({...current, audioSettings: {...current.audioSettings, ...changes}}));
    markDirty();
  }

  function updateProjectSettings(section, changes) {
    setData((current) => ({...current, [section]: {...current[section], ...changes}}));
    markDirty();
  }

  function applyStylePreset(preset) {
    const defaults = {news: ['split', 'editorial'], sport: ['overlay', 'stat'], technology: ['card', 'focus'], cinematic: ['cinematic', 'portrait'], minimal: ['minimal', 'topText'], dynamic: ['overlay', 'bottomCard']};
    const choices = defaults[preset];
    setData((current) => ({...current, videoConfig: {...current.videoConfig, stylePreset: preset}, scenes: current.scenes.map((scene, index) => scene.locked || (scene.layout && scene.layout !== 'auto') ? scene : {...scene, layout: choices ? choices[index % choices.length] : 'auto', motionIntensity: preset === 'cinematic' ? .45 : .6})}));
    markDirty();
  }

  function changeSceneLayout(newLayout) {
    const sceneId = selectedScene?.id;
    if (!sceneId) return;
    console.info(`[LAYOUT CHANGE]\nsceneId=${sceneId}\noldLayout=${selectedScene.layout || 'auto'}\nnewLayout=${newLayout}`);
    setData((current) => ({...current, scenes: current.scenes.map((scene) => {
      if (scene.id !== sceneId) return scene;
      return {...scene, layout: newLayout};
    })}));
    markDirty();
  }

  function updateSceneMedia(changes) {
    const sceneId = selectedScene?.id;
    if (!sceneId) return;
    setData((current) => ({...current, scenes: current.scenes.map((scene) => scene.id === sceneId ? {...scene, ...changes} : scene)}));
    markDirty();
  }

  function chooseSceneImage(image, target = 'primary') {
    const publicUrl = image?.publicUrl || image?.imageUrl || image?.url;
    if (!publicUrl) return;
    if (target === 'secondary') updateSceneMedia({secondaryImageUrl: publicUrl, secondaryImagePath: image.localPath || null});
    else updateSceneMedia({userSelectedImageUrl: publicUrl, imagePath: image.localPath || null, imageSource: 'manual'});
    setImagePicker(null);
  }

  async function uploadSceneImage(event, target = 'primary') {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageLoading(true); setError('');
    try {
      const body = new FormData(); body.append('image', file);
      const uploaded = await api('/api/media/upload', {method: 'POST', body});
      const image = {...uploaded, caption: file.name, uploaded: true};
      setData((current) => ({...current, uploadedImages: [...(current.uploadedImages || []), image]}));
      chooseSceneImage(image, target);
    } catch (err) { setError(err.message); }
    finally { setImageLoading(false); event.target.value = ''; }
  }

  async function regenerateVoice() {
    setVoiceLoading(true); setError('');
    try {
      const voice = await api('/api/voice', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({scene: selectedScene, narration: selectedScene.narration})});
      updateSelected(voice);
    } catch (err) { setError(err.message); }
    finally { setVoiceLoading(false); }
  }

  async function rebuildScript() {
    void saveSnapshot();
    setScriptLoading(true); setError(''); playerRef.current?.pause();
    try {
      const rebuilt = await api('/api/script/rebuild', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({article: data.article, storyScript: data.storyScript})});
      setData((current) => ({...current, ...rebuilt})); setSelectedIndex(0); setCurrentFrame(0); setRenderJob(null); setIsDirty(false); setStoryScriptDirty(false); setVideoVersion((value) => value + 1);
    } catch (err) { setError(err.message); }
    finally { setScriptLoading(false); }
  }

  async function uploadMusic(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setMusicLoading(true); setError('');
    try {
      const body = new FormData(); body.append('audio', file);
      const uploaded = await api('/api/music', {method: 'POST', body});
      updateAudioSettings({musicUrl: uploaded.musicUrl, musicName: uploaded.name});
    } catch (err) { setError(err.message); }
    finally { setMusicLoading(false); event.target.value = ''; }
  }

  function selectScene(index) {
    setSelectedIndex(index);
    const frame = (sceneStarts[index] || 0) + (index > 0 ? TRANSITION_FRAMES + 1 : 1);
    playerRef.current?.seekTo(frame);
    setCurrentFrame(frame);
  }

  function moveScene(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= data.scenes.length) return;
    setData((current) => {
      const scenes = [...current.scenes];
      [scenes[index], scenes[target]] = [scenes[target], scenes[index]];
      return {...current, scenes};
    });
    setSelectedIndex(target); markDirty();
  }

  function deleteScene(index) {
    if (data.scenes.length <= 1) return;
    setData((current) => ({...current, scenes: current.scenes.filter((_, position) => position !== index)}));
    setSelectedIndex((value) => Math.min(value > index ? value - 1 : value, data.scenes.length - 2));
    markDirty();
  }

  function reorderScenes(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to || from < 0 || to < 0 || from >= data.scenes.length || to >= data.scenes.length) return;
    setData((current) => { const scenes = [...current.scenes]; const [moved] = scenes.splice(from, 1); scenes.splice(to, 0, moved); return {...current, scenes}; });
    setSelectedIndex(to); markDirty();
  }

  function toggleSceneLock() {
    if (!selectedScene) return;
    updateSelected({locked: !selectedScene.locked});
  }

  function addBrollImage(image) {
    const url = image?.publicUrl || image?.imageUrl || image?.url;
    if (!url || !selectedScene) return;
    const existing = selectedScene.media || [];
    const media = [...existing, {type: 'image', url, start: 0, duration: 0, fit: selectedScene.imageFit || 'cover', focusX: selectedScene.focusX ?? 50, focusY: selectedScene.focusY ?? 50, zoom: selectedScene.zoom ?? 1}].map((item, index, items) => ({...item, start: selectedScene.duration * index / items.length, duration: selectedScene.duration / items.length}));
    updateSelected({media});
  }

  function moveBroll(index, direction) {
    const target = index + direction; const media = [...(selectedScene.media || [])];
    if (target < 0 || target >= media.length) return;
    [media[index], media[target]] = [media[target], media[index]];
    updateSelected({media: media.map((item, position) => ({...item, start: selectedScene.duration * position / media.length, duration: selectedScene.duration / media.length}))});
  }

  function removeBroll(index) {
    const remaining = (selectedScene.media || []).filter((_, position) => position !== index);
    updateSelected({media: remaining.map((item, position) => ({...item, start: selectedScene.duration * position / Math.max(1, remaining.length), duration: selectedScene.duration / Math.max(1, remaining.length)}))});
  }

  function autoBeautify() {
    void saveSnapshot();
    const visualLayouts = ['overlay', 'split', 'editorial', 'cinematic', 'card', 'focus', 'topText', 'bottomCard'];
    const articleImages = data.article.images || [];
    setData((current) => ({...current, scenes: current.scenes.map((scene, index) => {
      if (scene.locked) return scene;
      const hasNumber = /\d/u.test(`${scene.headline} ${scene.text}`);
      const manualLayout = scene.layout && scene.layout !== 'auto';
      const layout = manualLayout ? scene.layout : (scene.media || []).length > 1 ? 'duo' : hasNumber ? 'stat' : visualLayouts[index % visualLayouts.length];
      let media = scene.media || [];
      if (media.length < 2 && Number(scene.duration) > 7 && articleImages.length > 1 && scene.imageSource !== 'manual') {
        const candidate = articleImages[(index + 1) % articleImages.length]; const url = candidate?.publicUrl || candidate?.imageUrl || candidate?.url;
        if (url && !media.some((item) => item.url === url)) media = [...media, {type: 'image', url}];
      }
      media = media.map((item, mediaIndex, items) => ({...item, start: scene.duration * mediaIndex / items.length, duration: scene.duration / items.length}));
      return {...scene, layout, media, motionIntensity: .6, transition: hasNumber ? 'zoom' : 'crossfade'};
    })}));
    markDirty();
  }

  function optimizeCurrentScene() {
    if (!selectedScene || selectedScene.locked) return;
    const optimized = optimizeSceneQuality(selectedScene, {articleImages: data.article.images || [], index: selectedIndex, previousLayout: data.scenes[selectedIndex - 1]?.layout});
    updateSelected(optimized);
  }

  function optimizeWholeVideo() {
    void saveSnapshot();
    const optimized = optimizeVideoQuality(data);
    setData(optimized.project); markDirty();
    setRebuildStage(`Đã tối ưu ${optimized.fixes.length} mục`); setRebuildSuccess(true);
    return optimized.project;
  }

  async function finalizeVideo() {
    const optimized = optimizeVideoQuality(data);
    setData(optimized.project); markDirty();
    await rebuildVideo({projectOverride: optimized.project});
  }

  function togglePlayback() {
    if (playing) playerRef.current?.pause(); else playerRef.current?.play();
    setPlaying(!playing);
  }

  async function rebuildVideo({forExport = false, projectOverride = null} = {}) {
    if (!forExport) void saveSnapshot();
    if (rebuildLoading) return null;
    setRebuildLoading(true); setRebuildSuccess(false); setError(''); playerRef.current?.pause();
    setRebuildStage(forExport ? 'Đang áp dụng thay đổi trước khi xuất...' : 'Đang áp dụng thay đổi...');
    try {
      const sourceData = projectOverride || data;
      const needsVoice = sourceData.audioSettings?.voiceEnabled !== false && sourceData.scenes.some((scene) => !scene.audio);
      setRebuildStage(needsVoice || storyScriptDirty ? 'Đang cập nhật giọng đọc...' : 'Đang cập nhật cảnh...');
      const rebuilt = await api('/api/video/rebuild', {
        method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({...sourceData, videoVersion, storyScriptChanged: storyScriptDirty}),
      });
      const nextData = normalizeProject({...sourceData, scenes: rebuilt.scenes, storyScript: rebuilt.storyScript || sourceData.storyScript, videoVersion: rebuilt.videoVersion});
      setRebuildStage('Đang đồng bộ thời lượng...');
      appliedStoryScriptRef.current = nextData.storyScript || '';
      setData(nextData); setVideoVersion(rebuilt.videoVersion); setIsDirty(false); setStoryScriptDirty(false); setRenderJob(null);
      setCurrentFrame(0); setRebuildStage('Hoàn tất'); setRebuildSuccess(true);
      return nextData;
    } catch (err) { setError(err.message); return null; }
    finally { setRebuildLoading(false); }
  }

  function requestExport() {
    setPreflight(validateVideoProject(data));
  }

  async function performExport() {
    if (['queued', 'rendering'].includes(renderJob?.status)) return;
    let exportData = data;
    if (isDirty) {
      exportData = await rebuildVideo({forExport: true});
      if (!exportData) { setPreflight(null); return; }
    }
    setError(''); setRenderJob({status: 'queued', progress: 0, stage: 'Đang chuẩn bị video...'});
    try {
      const response = await api('/api/render', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(exportData)});
      setRenderJob({...response, status: 'queued', progress: 1, stage: 'Đang chuẩn bị video...'});
    } catch (err) { setError(err.message); setRenderJob(null); }
    finally { setPreflight(null); }
  }

  const exportVideo = requestExport;
  const published = data?.article.publishedAt ? new Date(data.article.publishedAt) : null;
  const articleMeta = [data?.article.author, published && !Number.isNaN(published.valueOf()) ? published.toLocaleDateString() : null].filter(Boolean).join(' / ');

  return <main className={data ? 'project-open' : ''}>
    <header className="topbar">
      <a className="brand" href="/" onClick={(event) => { if (data) { event.preventDefault(); resetProject(); } }}><span className="logo"><Film size={17}/></span><span>Article2Video<small>Biến bài viết thành video ngắn tự động</small></span></a>
      {data ? <button className="new-project" onClick={resetProject}><ChevronLeft size={15}/> Dự án mới</button> : <span className="local-pill"><i/> Chạy trên máy của bạn</span>}
    </header>

    {!data && <section className="hero">
      <div className="eyebrow"><Sparkles size={13}/> BÀI VIẾT THÀNH VIDEO NGẮN</div>
      <h1>Biến bài viết thành<br/><em>video ngắn tự động.</em></h1>
      <p>Dán đường dẫn bài viết để tạo video dọc có thể chỉnh sửa và xuất ngay trên máy.</p>
      <form className="url-form" onSubmit={generate}>
        <Link2 size={20}/><input type="url" required placeholder="Dán đường dẫn bài viết..." value={url} onChange={(event) => setUrl(event.target.value)} disabled={loading}/>
        <button disabled={loading}>{loading ? <><LoaderCircle className="spin" size={18}/> Đang tạo video...</> : <><WandSparkles size={17}/> Tạo video</>}</button>
      </form>
      <div className="input-hint">Hỗ trợ VnExpress, Dân Trí, VietnamNet và nhiều trang bài viết khác.</div>
      {loading && <div className="process-panel">
        <div className="process-title"><LoaderCircle className="spin" size={16}/><span>{generationStage}</span><b>{generationProgress}%</b></div>
        <div className="progress"><i style={{width: `${generationProgress}%`}}/></div>
        <div className="process-steps">{processingSteps.map((label, index) => <span className={index < step ? 'done' : index === step ? 'active' : ''} key={label}>{index < step ? <Check size={12}/> : index === step ? <LoaderCircle className="spin" size={12}/> : <i/>}{label}</span>)}</div>
      </div>}
      {error && <div className="error" role="alert"><strong>Không thể tạo video.</strong><span>{error}</span></div>}
    </section>}

    {!data && !loading && <section className="recent-projects"><header><div><h2>Dự án gần đây</h2><p>Dự án được lưu trên máy và có thể mở lại sau khi khởi động lại.</p></div><label className="import-project">Nhập dự án<input type="file" accept="application/json,.json" onChange={importProjectFile}/></label></header>{recentProjects.length ? <div className="recent-grid">{recentProjects.map((project) => <article key={project.id}><button className="recent-cover" onClick={() => openProject(project.id)} style={project.thumbnail ? {backgroundImage: `linear-gradient(#0002,#09090bd9),url("${project.thumbnail}")`} : {}}><Play size={18}/></button><div><b>{project.name}</b><span>{project.source || project.articleUrl}</span><small>{project.sceneCount} cảnh · {Math.round(project.duration)} giây · {new Date(project.updatedAt).toLocaleDateString('vi-VN')}</small></div><footer><button onClick={() => openProject(project.id)}>Mở</button><button onClick={() => duplicateProject(project.id)}>Nhân bản</button><button className="danger" onClick={() => removeProject(project.id)}>Xóa</button></footer></article>)}</div> : <div className="recent-empty">Chưa có dự án đã lưu.</div>}</section>}

    {!data && !loading && <section className="empty-state"><div className="empty-phone"><Play size={22} fill="currentColor"/></div><h2>Từ đường dẫn thành video dọc</h2><p>Dán đường dẫn bài viết để bắt đầu tạo cảnh, xem trước và xuất MP4 ngay trên máy.</p></section>}

    {data && <>
      {error && <div className="project-error error" role="alert"><strong>Đã xảy ra lỗi.</strong><span>{error}</span></div>}
      <section className="editor-shell">
        <aside className="scenes-panel panel">
          <div className="panel-heading"><div><span>DANH SÁCH CẢNH</span><small>{data.scenes.length} cảnh / {Math.round(duration / FPS)} giây</small></div></div>
          <div className="scene-list">{data.scenes.map((scene, index) => <article className={`scene-item ${index === selectedIndex ? 'selected' : ''}`} key={scene.id} onClick={() => selectScene(index)}>
            <div className="scene-thumb" style={getSceneImage(scene) ? {backgroundImage: `linear-gradient(180deg,transparent,#09090be6),url("${getSceneImage(scene)}")`} : {}}><span>{String(index + 1).padStart(2, '0')}</span></div>
            <div className="scene-copy"><b>Cảnh {String(index + 1).padStart(2, '0')}</b><p>{scene.headline}</p><small>{Number(scene.duration).toFixed(1)} giây / {layoutOptions.find((option) => option.value === scene.layout)?.label || 'Tự động'}</small></div>
            <div className="scene-actions"><button aria-label="Di chuyển cảnh lên" title="Di chuyển cảnh lên" disabled={index === 0} onClick={(event) => { event.stopPropagation(); moveScene(index, -1); }}><ArrowUp size={13}/></button><button aria-label="Di chuyển cảnh xuống" title="Di chuyển cảnh xuống" disabled={index === data.scenes.length - 1} onClick={(event) => { event.stopPropagation(); moveScene(index, 1); }}><ArrowDown size={13}/></button><button className="danger" aria-label="Xóa cảnh" title="Xóa cảnh" disabled={data.scenes.length === 1} onClick={(event) => { event.stopPropagation(); deleteScene(index); }}><Trash2 size={13}/></button></div>
          </article>)}</div>
        </aside>

        <section className="preview-stage" key={`video-${videoVersion}`}>
          <div className="v2-toolbar"><button disabled={!undoStackRef.current.length} onClick={() => applyHistory('undo')} title="Hoàn tác"><Undo2 size={13}/> Hoàn tác</button><button disabled={!redoStackRef.current.length} onClick={() => applyHistory('redo')} title="Làm lại"><Redo2 size={13}/> Làm lại</button><button onClick={autoBeautify}><WandSparkles size={13}/> Làm đẹp tự động</button><span className="save-status">{saveStatus}</span></div>
          <div className="quality-toolbar"><div><b>Chất lượng video</b><strong>{qualityReport?.score || 0}/100</strong><span>{qualityReport?.warnings.length || 0} cảnh báo</span></div><button onClick={optimizeWholeVideo}><Sparkles size={13}/> Tối ưu video</button><button className="finalize" disabled={rebuildLoading} onClick={finalizeVideo}><Check size={13}/> Hoàn thiện video</button></div>
          <button className="subtitle-karaoke-toggle" onClick={() => updateProjectSettings('subtitleSettings', {enabled: true, style: data.subtitleSettings?.style === 'karaoke' ? 'modern' : 'karaoke'})}>Phụ đề: {data.subtitleSettings?.style === 'karaoke' ? 'Karaoke nhẹ' : 'Hiện đại'}</button>
          <div className="preview-top"><span>XEM TRƯỚC</span><small>1080 × 1920 / 30 FPS</small></div>
          <V2Timeline scenes={data.scenes} selectedIndex={selectedIndex} currentFrame={currentFrame} totalFrames={duration} onSelect={selectScene} onReorder={reorderScenes}/>
          <div className="phone"><Player ref={playerRef} component={ArticleShort} inputProps={data} durationInFrames={duration} compositionWidth={1080} compositionHeight={1920} fps={FPS} loop onFrameUpdate={handleFrame} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} style={{width: '100%', height: '100%'}}/></div>
          <div className="player-controls"><button aria-label="Phát lại từ đầu" title="Phát lại từ đầu" onClick={() => { playerRef.current?.seekTo(0); setCurrentFrame(0); }}><RotateCcw size={16}/></button><button className="play-button" aria-label={playing ? 'Tạm dừng' : 'Phát video'} title={playing ? 'Tạm dừng' : 'Phát video'} onClick={togglePlayback}>{playing ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button><div className="timeline"><i style={{width: `${Math.min(100, currentFrame / duration * 100)}%`}}/></div><span>{formatTime(currentFrame)} / {formatTime(duration)}</span></div>
          <div className="article-info"><Globe2 size={15}/><div><b>{data.article.source}</b><span>{articleMeta || 'Đã tải bài viết thành công'}</span></div></div>
        </section>

        <aside className="properties-panel panel">
          <div className="panel-heading"><div><span>CẢNH {String(selectedIndex + 1).padStart(2, '0')}</span><small>Thuộc tính</small></div></div>
          {selectedScene && <button className={`lock-button ${selectedScene.locked ? 'locked' : ''}`} onClick={toggleSceneLock}>{selectedScene.locked ? <Lock size={13}/> : <Unlock size={13}/>} {selectedScene.locked ? 'Mở khóa cảnh' : 'Khóa cảnh'}</button>}
          {selectedScene && <section className="project-tools"><label>Tên dự án<input value={data.name || ''} onChange={(event) => {setData((current) => ({...current, name: event.target.value})); markDirty();}}/></label><div><button onClick={exportProjectFile}>Xuất dự án</button><label>Nhập dự án<input type="file" accept="application/json,.json" onChange={importProjectFile}/></label><button onClick={restorePreviousSnapshot}>Khôi phục phiên bản</button></div><details><summary>Thư viện media</summary><p>{data.article.images?.length || 0} ảnh bài viết · {data.uploadedImages?.length || 0} ảnh tải lên · {data.scenes.filter((scene) => scene.audio).length} audio narration</p></details><details><summary>Kiểm tra hệ thống</summary>{diagnostics ? <p>{Object.entries(diagnostics).filter(([key]) => !['status', 'port'].includes(key)).map(([key, value]) => `${value ? '✓' : '✕'} ${key}`).join(' · ')}</p> : <p>Đang kiểm tra...</p>}</details><details><summary>Phím tắt</summary><p>Space: Phát/Tạm dừng · Ctrl+Z: Hoàn tác · Ctrl+Y: Làm lại · Ctrl+S: Lưu</p></details></section>}
          {selectedScene && <div className="property-form">
            <section className="script-section"><div className="audio-title"><WandSparkles size={14}/><span>KỊCH BẢN LỜI DẪN</span></div><label>Toàn bộ lời dẫn<textarea value={data.storyScript || ''} maxLength={3000} onChange={(event) => { setData((current) => ({...current, storyScript: event.target.value})); setRenderJob(null); }}/><small>{storyWordCount} từ / khoảng {Math.max(1, Math.round(storyWordCount / 175 * 60))} giây</small></label><button className="regenerate" disabled={scriptLoading || !data.storyScript?.trim()} onClick={rebuildScript}>{scriptLoading ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} {scriptLoading ? 'Đang tạo lại kịch bản...' : 'Tạo lại cảnh và giọng đọc'}</button></section>
            <label>Tiêu đề<textarea className="headline-field" value={selectedScene.headline} maxLength={140} onChange={(event) => updateSelected({headline: event.target.value}, true)}/><small>{selectedScene.headline.length} / 140</small></label>
            <label>Nội dung<textarea value={selectedScene.text} maxLength={320} onChange={(event) => updateSelected({text: event.target.value}, true)}/><small>{selectedScene.text.length} / 320</small></label>
            <label>Thời lượng <span className="duration-value">{Number(selectedScene.duration).toFixed(1)} giây</span><input className="range" type="range" min="2" max="30" step="0.5" value={selectedScene.duration} onChange={(event) => updateSelected({duration: Number(event.target.value)})}/></label>
            <fieldset><legend>Bố cục</legend><div className="layout-grid">{layoutOptions.map((option) => { const needsImage = ['overlay', 'split', 'editorial', 'portrait', 'cinematic', 'card', 'focus', 'duo', 'topText', 'bottomCard'].includes(option.value); const disabled = needsImage && !getSceneImage(selectedScene); return <button type="button" className={selectedScene.layout === option.value ? 'active' : ''} aria-pressed={selectedScene.layout === option.value} disabled={disabled} title={disabled ? 'Cảnh này chưa có hình ảnh.' : `Chọn bố cục ${option.label}`} key={option.value} onClick={() => changeSceneLayout(option.value)}><i>{option.symbol}</i>{option.label}</button>; })}</div>{!getSceneImage(selectedScene) && <small className="layout-notice">Cảnh này chưa có ảnh phù hợp.</small>}</fieldset>
            <section className="scene-image-editor"><div className="audio-title"><span>HÌNH ẢNH</span></div><div className="image-status"><div className="image-mini" style={getSceneImage(selectedScene) ? {backgroundImage: `url(${getSceneImage(selectedScene)})`} : {}}/><div><b>{getSceneImage(selectedScene) ? 'Ảnh hiện tại' : 'Cảnh chưa có ảnh'}</b><span>{selectedScene.imageSource === 'manual' ? 'Ảnh do bạn chọn' : 'Ảnh từ bài viết'}</span></div></div><div className="image-actions"><button type="button" onClick={() => setImagePicker({target: 'primary'})}>Chọn ảnh bài viết</button><label>{imageLoading ? 'Đang tải...' : 'Tải ảnh lên'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={(event) => uploadSceneImage(event, 'primary')}/></label><button type="button" disabled={!getSceneImage(selectedScene)} onClick={() => updateSceneMedia({userSelectedImageUrl: null, imageUrl: null, image: null, imagePath: null, imageSource: 'manual'})}>Xóa ảnh</button></div><div className="secondary-row"><span>Ảnh phụ</span><div className="image-mini" style={selectedScene.secondaryImageUrl ? {backgroundImage: `url(${selectedScene.secondaryImageUrl})`} : {}}/><button type="button" onClick={() => setImagePicker({target: 'secondary'})}>Chọn ảnh</button><label>Tải ảnh<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={(event) => uploadSceneImage(event, 'secondary')}/></label>{selectedScene.secondaryImageUrl && <button type="button" onClick={() => updateSceneMedia({secondaryImageUrl: null, secondaryImagePath: null})}>Xóa</button>}</div>{selectedScene.layout === 'duo' && !selectedScene.secondaryImageUrl && <small className="layout-notice">Cảnh này chỉ có một ảnh.</small>}<label>Cách hiển thị<select value={selectedScene.imageFit || 'auto'} onChange={(event) => updateSceneMedia({imageFit: event.target.value})}><option value="auto">Tự động</option><option value="cover">Cắt đầy khung</option><option value="contain">Hiển thị toàn ảnh</option></select></label><label>Vị trí ảnh<select value={selectedScene.imagePosition || '50% 50%'} onChange={(event) => updateSceneMedia({imagePosition: event.target.value})}><option value="50% 20%">Phía trên</option><option value="50% 50%">Chính giữa</option><option value="50% 80%">Phía dưới</option><option value="25% 50%">Bên trái</option><option value="75% 50%">Bên phải</option></select></label><label>Chuyển động ảnh <span className="duration-value">{Math.round((selectedScene.motionIntensity ?? .6) * 100)}%</span><input className="range" type="range" min="0" max="1" step="0.1" value={selectedScene.motionIntensity ?? .6} onChange={(event) => updateSceneMedia({motionIntensity: Number(event.target.value)})}/></label></section>
            <section className="v2-section"><h4>PHỤ ĐỀ</h4><div className="v2-row"><label>Hiển thị<select value={data.subtitleSettings?.enabled === false ? 'off' : 'on'} onChange={(event) => updateProjectSettings('subtitleSettings', {enabled: event.target.value === 'on'})}><option value="on">Bật</option><option value="off">Tắt</option></select></label><label>Kiểu phụ đề<select value={data.subtitleSettings?.style || 'modern'} onChange={(event) => updateProjectSettings('subtitleSettings', {style: event.target.value})}><option value="modern">Hiện đại</option><option value="minimal">Tối giản</option><option value="bold">Đậm</option><option value="news">Tin tức</option></select></label></div></section>
            <section className="v2-section"><h4>HIỆU ỨNG & CẮT ẢNH</h4><label>Chuyển cảnh<select value={selectedScene.transition || 'auto'} onChange={(event) => updateSelected({transition: event.target.value})}><option value="auto">Tự động</option><option value="crossfade">Hòa ảnh</option><option value="slide">Trượt</option><option value="zoom">Thu phóng</option><option value="fade">Mờ</option><option value="none">Không hiệu ứng</option></select></label><label>Focus ngang <span className="duration-value">{selectedScene.focusX ?? 50}%</span><input className="range" type="range" min="0" max="100" value={selectedScene.focusX ?? 50} onChange={(event) => updateSelected({focusX: Number(event.target.value), imagePosition: `${event.target.value}% ${selectedScene.focusY ?? 50}%`})}/></label><label>Focus dọc <span className="duration-value">{selectedScene.focusY ?? 50}%</span><input className="range" type="range" min="0" max="100" value={selectedScene.focusY ?? 50} onChange={(event) => updateSelected({focusY: Number(event.target.value), imagePosition: `${selectedScene.focusX ?? 50}% ${event.target.value}%`})}/></label><label>Mức phóng <span className="duration-value">{Number(selectedScene.zoom ?? 1).toFixed(1)}×</span><input className="range" type="range" min="1" max="1.5" step="0.05" value={selectedScene.zoom ?? 1} onChange={(event) => updateSelected({zoom: Number(event.target.value)})}/></label></section>
            <section className="v2-section"><h4>B-ROLL CỦA CẢNH</h4><div className="broll-list">{(selectedScene.media || []).map((media, index) => <div className="broll-item" key={`${media.url}-${index}`}><img src={media.url} alt={`B-roll ${index + 1}`}/><div><button onClick={() => moveBroll(index, -1)} disabled={index === 0}>←</button><button onClick={() => removeBroll(index)}>×</button><button onClick={() => moveBroll(index, 1)} disabled={index === selectedScene.media.length - 1}>→</button></div></div>)}</div><button className="lock-button" disabled={!data.article.images?.length} onClick={() => addBrollImage(data.article.images[(selectedScene.media?.length || 0) % data.article.images.length])}>Thêm ảnh từ bài viết</button></section>
            <section className="v2-section"><h4>PHONG CÁCH</h4><label>Preset<select value={data.videoConfig?.stylePreset || 'auto'} onChange={(event) => applyStylePreset(event.target.value)}><option value="auto">Tự động</option><option value="news">Tin tức</option><option value="sport">Thể thao</option><option value="technology">Công nghệ</option><option value="cinematic">Điện ảnh</option><option value="minimal">Tối giản</option><option value="dynamic">Năng động</option></select></label></section>
            <section className="v2-section"><h4>ĐỊNH DẠNG VIDEO</h4><div className="v2-row"><label>Khung hình<select value={data.videoConfig?.preset || 'vertical'} onChange={(event) => updateProjectSettings('videoConfig', {preset: event.target.value})}><option value="vertical">TikTok / Reels / Shorts — 1080×1920</option></select></label><label>Chất lượng<select value={data.videoConfig?.quality || 'standard'} onChange={(event) => updateProjectSettings('videoConfig', {quality: event.target.value})}><option value="fast">Nhanh</option><option value="standard">Chuẩn</option><option value="high">Cao</option></select></label></div></section>
            <section className="v2-section quality-inspector"><h4>CHẤT LƯỢNG CẢNH <strong>{qualityReport?.sceneReports[selectedIndex]?.score || 0}/100</strong></h4>{qualityReport?.sceneReports[selectedIndex]?.issues.length ? <ul>{qualityReport.sceneReports[selectedIndex].issues.map((issue) => <li key={issue}>⚠ {issue}</li>)}</ul> : <p>✓ Cảnh đang ở trạng thái tốt</p>}<button className="lock-button" disabled={selectedScene.locked} onClick={optimizeCurrentScene}>{selectedScene.locked ? 'Cảnh đang khóa' : 'Tối ưu cảnh này'}</button></section>
            <div className="audio-section">
              <div className="audio-title"><Mic2 size={14}/><span>ÂM THANH</span><button aria-label={data.audioSettings?.voiceEnabled !== false ? 'Tắt giọng đọc' : 'Bật giọng đọc'} title={data.audioSettings?.voiceEnabled !== false ? 'Tắt giọng đọc' : 'Bật giọng đọc'} className={`toggle ${data.audioSettings?.voiceEnabled !== false ? 'on' : ''}`} onClick={() => updateAudioSettings({voiceEnabled: data.audioSettings?.voiceEnabled === false})}><i/></button></div>
              <label>Lời dẫn<textarea value={selectedScene.narration || ''} maxLength={500} onChange={(event) => updateSelected({narration: event.target.value, audio: null, narrationDuration: null})}/><small>{(selectedScene.narration || '').length} / 500</small></label>
              <button className="regenerate" disabled={voiceLoading || !selectedScene.narration?.trim()} onClick={regenerateVoice}>{voiceLoading ? <LoaderCircle className="spin" size={14}/> : <RefreshCw size={14}/>} {voiceLoading ? 'Đang tạo giọng đọc...' : selectedScene.audio ? 'Tạo lại giọng đọc' : 'Tạo giọng đọc'}</button>
              <div className={`voice-status ${selectedScene.audio ? 'ready' : 'stale'}`}>{selectedScene.audio ? <><Check size={12}/> Giọng nam tiếng Việt — Nam Minh / {selectedScene.narrationDuration?.toFixed(1)} giây</> : <>Giọng đọc cần được tạo lại</>}</div>
              <label>Âm lượng giọng đọc <span className="duration-value">{Math.round((data.audioSettings?.voiceVolume ?? 1) * 100)}%</span><input className="range" type="range" min="0" max="1.2" step="0.05" value={data.audioSettings?.voiceVolume ?? 1} onChange={(event) => updateAudioSettings({voiceVolume: Number(event.target.value)})}/></label>
              <div className="music-row"><Music2 size={14}/><div><b>Nhạc nền</b><span>{data.audioSettings?.musicName || 'Chưa chọn nhạc nền (hỗ trợ MP3, WAV, M4A)'}</span></div>{data.audioSettings?.musicUrl ? <button aria-label="Xóa nhạc nền" title="Xóa nhạc nền" onClick={() => updateAudioSettings({musicUrl: null, musicName: null})}><X size={13}/></button> : <label className="upload-button">{musicLoading ? <LoaderCircle className="spin" size={13}/> : <Upload size={13}/>} Chọn tệp nhạc<input type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a,.aac" onChange={uploadMusic}/></label>}</div>
              {data.audioSettings?.musicUrl && <label>Âm lượng nhạc nền <span className="duration-value">{Math.round((data.audioSettings?.musicVolume ?? .14) * 100)}%</span><input className="range" type="range" min="0" max="0.5" step="0.01" value={data.audioSettings?.musicVolume ?? .14} onChange={(event) => updateAudioSettings({musicVolume: Number(event.target.value)})}/></label>}
            </div>
          </div>}
          <div className="export-area">
            <div className={`rebuild-indicator ${isDirty ? 'dirty' : rebuildSuccess ? 'success' : ''}`}><i/>{isDirty ? 'Có thay đổi chưa được áp dụng' : rebuildSuccess ? 'Đã cập nhật video' : `Phiên bản video ${videoVersion}`}</div>
            <button className={`rebuild-video-button ${isDirty ? 'attention' : ''}`} disabled={rebuildLoading || !data.scenes.length || ['queued', 'rendering'].includes(renderJob?.status)} onClick={() => rebuildVideo()}>{rebuildLoading ? <><LoaderCircle className="spin" size={18}/> Đang tạo lại...</> : <><RefreshCw size={18}/> Tạo lại video</>}</button>
            {rebuildLoading && <div className="rebuild-overlay"><LoaderCircle className="spin" size={14}/><span>{rebuildStage || 'Đang tạo lại video...'}</span></div>}
            <button className="render-button" disabled={!data.scenes.length || ['queued', 'rendering'].includes(renderJob?.status)} onClick={exportVideo}>{['queued', 'rendering'].includes(renderJob?.status) ? <><LoaderCircle className="spin" size={18}/> Đang xuất video...</> : <><ArrowDownToLine size={18}/> Xuất MP4</>}</button>
            {renderJob && <div className={`render-status ${renderJob.status}`}><div><span>{stageText(renderJob.stage)}</span><b>{renderJob.progress || 0}%</b></div><div className="progress"><i style={{width: `${renderJob.progress || 0}%`}}/></div></div>}
            {renderJob?.status === 'complete' && <><div className="render-complete"><Check size={14}/> Xuất video thành công</div><a className="download" href={renderJob.outputUrl || renderJob.downloadUrl} download={renderJob.filename}><ArrowDownToLine size={16}/> Tải video MP4<small>{(renderJob.size / 1024 / 1024).toFixed(1)} MB</small></a></>}
          </div>
        </aside>
      </section>
    </>}
    {data && imagePicker && <div className="image-modal-backdrop" onClick={() => setImagePicker(null)}><section className="image-modal" role="dialog" aria-modal="true" aria-label="Chọn hình ảnh" onClick={(event) => event.stopPropagation()}><header><div><b>Chọn hình ảnh</b><span>{imagePicker.target === 'secondary' ? 'Chọn ảnh phụ cho cảnh' : 'Chọn ảnh chính cho cảnh'}</span></div><button type="button" aria-label="Đóng" title="Đóng" onClick={() => setImagePicker(null)}><X size={17}/></button></header><div className="image-library-grid">{[...(data.article.images || []), ...(data.uploadedImages || [])].map((image, index) => { const imageUrl = image.publicUrl || image.imageUrl || image.url; const active = imagePicker.target === 'secondary' ? selectedScene?.secondaryImageUrl === imageUrl : getSceneImage(selectedScene) === imageUrl; return <button type="button" className={active ? 'active' : ''} key={`${imageUrl}-${index}`} onClick={() => chooseSceneImage(image, imagePicker.target)}><img src={imageUrl} alt={image.caption || `Ảnh ${index + 1}`}/><span>{image.caption || image.alt || `Ảnh ${index + 1}`}</span></button>; })}</div><footer><label>{imageLoading ? 'Đang tải ảnh...' : 'Tải ảnh từ máy'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={(event) => uploadSceneImage(event, imagePicker.target)}/></label><button type="button" onClick={() => setImagePicker(null)}>Đóng</button></footer></section></div>}
    {data && preflight && <div className="preflight-backdrop"><section className="preflight-modal" role="dialog" aria-modal="true"><h3>Kiểm tra video</h3><ul>{preflight.checks.map((item) => <li className="ok" key={item}>✓ {item}</li>)}{preflight.warnings.map((item) => <li className="warn" key={item}>⚠ {item}</li>)}{preflight.errors.map((item) => <li className="bad" key={item}>× {item}</li>)}</ul><div className="preflight-actions"><button onClick={() => setPreflight(null)}>Đóng</button><button className="primary" disabled={!preflight.valid} onClick={performExport}>Tiếp tục xuất MP4</button></div></section></div>}
    {toast && <div className={`app-toast ${toast.type}`}>{toast.message}</div>}
  </main>;
}
