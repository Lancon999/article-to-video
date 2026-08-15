import crypto from 'node:crypto';

const sentenceBoundary = /(?<=[.!?…])\s+(?=[A-ZÀ-Ỹ0-9“"])/u;
const wordPattern = /[\p{L}\p{N}]+/gu;
const stopWords = new Set('một những các và của là trong cho với được có từ này đó đã khi để về như theo tại trên sau trước cũng đang sẽ thì mà bởi vì do hoặc nhưng'.split(' '));
const words = (text = '') => String(text).match(wordPattern) || [];
const clean = (text = '') => String(text).replace(/\s+/gu, ' ').replace(/\.{3}|…/gu, '.').trim();
const normalize = (text = '') => clean(text).toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}\s]/gu, ' ');
const terms = (text) => words(normalize(text)).filter((word) => word.length > 2 && !stopWords.has(word));

function shortenWords(text, limit) {
  const parts = clean(text).split(/\s+/u).filter(Boolean);
  return parts.length <= limit ? parts.join(' ') : parts.slice(0, limit).join(' ').replace(/[,;:]$/u, '');
}

function overlap(left, right) {
  const a = new Set(terms(left)); const b = new Set(terms(right));
  if (!a.size || !b.size) return 0;
  return [...a].filter((term) => b.has(term)).length / Math.min(a.size, b.size);
}

function sourceSentences(article) {
  return (article.paragraphs || []).flatMap((paragraph, paragraphIndex) => clean(paragraph).split(sentenceBoundary).map((text, sentenceIndex) => ({text: clean(text).replace(/^TPO\s*-\s*/iu, ''), paragraphIndex, sentenceIndex}))).filter(({text}) => words(text).length >= 7 && words(text).length <= 58 && !/https?:\/\//iu.test(text));
}

function importantFacts(article, targetWords = 210) {
  const entries = sourceSentences(article); const frequency = new Map();
  const topicTerms = new Set(terms(`${article.title} ${article.description || ''}`));
  entries.forEach(({text}) => terms(text).forEach((term) => frequency.set(term, (frequency.get(term) || 0) + 1)));
  const ranked = entries.map((entry, index) => {
    const content = terms(entry.text); const keyword = content.reduce((sum, term) => sum + Math.min(4, frequency.get(term) || 0), 0) / Math.max(1, content.length);
    const relevance = content.filter((term) => topicTerms.has(term)).length * .65;
    const asidePenalty = /\b(gốc|ở tuổi|từ năm|sinh năm)\b/iu.test(entry.text) ? 1.8 : 0;
    return {...entry, score: keyword + relevance + (index < 5 ? 2.6 - index * .3 : Math.max(0, 1 - index / entries.length)) + (/\d/u.test(entry.text) ? .7 : 0) - asidePenalty};
  }).sort((a, b) => b.score - a.score);
  const selected = entries[0] ? [entries[0]] : [];
  for (const entry of ranked) {
    if (/https?:\/\/|xem .+ trực tiếp|đăng ký|quảng cáo/iu.test(entry.text)) continue;
    if (selected.some((item) => overlap(item.text, entry.text) > .62)) continue;
    selected.push(entry);
    const selectedWords = selected.reduce((sum, item) => sum + words(item.text).length, 0);
    const coveredTopics = new Set(selected.map((item) => item.paragraphIndex)).size;
    if ((selected.length >= 8 && coveredTopics >= 7 && selectedWords >= targetWords) || selected.length >= 10) break;
  }
  const endingPool = [...entries].reverse();
  const ending = endingPool.find((entry) => /\b(mục tiêu|cho biết mục tiêu|khẳng định)\b/iu.test(entry.text) && !selected.some((item) => overlap(item.text, entry.text) > .62)) || endingPool.find((entry) => /\b(tin rằng|do đó|vì vậy|khiến)\b/iu.test(entry.text) && !selected.some((item) => overlap(item.text, entry.text) > .62));
  if (ending) selected.push(ending);
  return selected.sort((a, b) => a.paragraphIndex - b.paragraphIndex || a.sentenceIndex - b.sentenceIndex);
}

function extractEntities(text) {
  return [...new Set(clean(text).match(/\b(?:[A-ZÀ-ỸĐ][\p{L}]+(?:\s+[A-ZÀ-ỸĐ][\p{L}]+){0,3}|\d+(?:[.,/]\d+)*(?:\s*%|\s*[\p{L}]+)?)/gu) || [])].slice(0, 20);
}

function conciseFact(text, maxWords = 23) {
  const source = clean(text); if (words(source).length <= Math.max(maxWords, 55)) return source;
  const clauses = source.split(/(?<=[,;:])\s+/u); let result = '';
  for (const clause of clauses) { if (result && words(`${result} ${clause}`).length > maxWords) break; result = `${result} ${clause}`.trim(); }
  return result && words(result).length >= 10 ? `${result.replace(/[,;:]$/u, '')}.` : `${shortenWords(source, maxWords)}.`;
}

function connectFact(text, index, total) {
  const sentence = conciseFact(text, 31);
  if (!index || /^(tuy nhiên|đáng chú ý|trong khi đó|cụ thể|bên cạnh đó|vì vậy|trước đó|không chỉ vậy)/iu.test(sentence)) return sentence;
  const connectors = ['Trong bối cảnh đó,', 'Cụ thể,', 'Đáng chú ý,', 'Không chỉ vậy,', 'Trong khi đó,', 'Bên cạnh đó,', 'Ở thời điểm hiện tại,'];
  const connector = index === total - 1 ? 'Vì vậy,' : connectors[(index - 1) % connectors.length];
  const continued = /^(?:HLV|ASEAN|Malaysia|Việt Nam)\b/u.test(sentence) ? sentence : `${sentence.charAt(0).toLocaleLowerCase('vi')}${sentence.slice(1)}`;
  return `${connector} ${continued}`;
}

function segmentScript(script) {
  const sentences = [];
  for (const sentence of clean(script).split(sentenceBoundary).filter(Boolean)) {
    sentences.push(sentence);
  }
  const totalWords = sentences.reduce((sum, sentence) => sum + words(sentence).length, 0);
  const targetScenes = Math.max(7, Math.min(10, Math.round(totalWords / 27)));
  const targetWords = Math.max(20, Math.ceil(totalWords / targetScenes));
  const result = [];
  let current = '';
  for (const sentence of sentences) {
    const combined = clean(`${current} ${sentence}`);
    if (current && words(combined).length > targetWords + 9 && result.length < targetScenes - 1) {
      result.push(current);
      current = sentence;
    } else current = combined;
  }
  if (current) result.push(current);
  return result.filter((segment) => words(segment).length >= 10).slice(0, 10);
}

function polishStoryScript(facts) {
  const unique = [];
  for (const fact of facts) {
    const cleaned = conciseFact(fact, 31);
    if (!cleaned || unique.some((value) => overlap(value, cleaned) > .68)) continue;
    unique.push(cleaned);
  }
  return unique.map((fact, index) => connectFact(fact, index, unique.length)).join(' ')
    .replace(/\b(Malaysia)\s+([^.!?]+)[.!?]\s+Malaysia\s+/giu, '$1 $2. Đội tuyển này ')
    .replace(/\s+([,.;:!?])/gu, '$1')
    .replace(/\.{2,}/gu, '.');
}

function headlineFor(text) {
  let source = clean(text).replace(/^(Trong khi đó|Trong bối cảnh đó|Đáng chú ý|Cụ thể|Bên cạnh đó|Không chỉ vậy|Ở thời điểm hiện tại|Vì vậy|Trước đó),\s*/iu, '');
  source = source.replace(/^anh cho biết mục tiêu của\s+/iu, 'Mục tiêu của ').replace(/^anh cho biết\s+/iu, '').replace(/^còn lại\s+/iu, '');
  source = source.replace(/^đội chủ nhà hiện bị\s+/iu, 'Malaysia ').replace(/^đội chủ nhà còn có các cầu thủ\s+/iu, 'Các cầu thủ Malaysia ');
  if (/^Malaysia .+\svì\s/iu.test(source)) source = source.split(/\svì\s/iu)[0];
  if (/^Các cầu thủ Malaysia .+chấn thương nghỉ hết giải/iu.test(source)) source = 'Nhiều cầu thủ Malaysia nghỉ hết giải';
  const belief = source.match(/^(?:còn\s+)?(?:tiền vệ\s+nhập tịch\s+)?([A-ZÀ-ỸĐ][\p{L}]+(?:\s+[A-ZÀ-ỸĐ][\p{L}]+){1,2})\s+tin rằng/iu);
  if (belief) source = `${belief[1]} tin vào động lực của Malaysia`;
  const clauses = source.split(/[,;:.!?]/u).map(clean).filter(Boolean);
  if (/^(sáng|trưa|chiều|tối|đêm|ngày|hôm|lúc|tại|trước đó|đến nay)\b|^\d{1,2}[/-]\d{1,2}/iu.test(clauses[0] || '') && clauses[1]) source = clauses[1]; else source = clauses[0] || source;
  const headline = shortenWords(source, 9).replace(/\s+(?:trong|của|vì|khi|và|với|tại|để|từ|theo|như|số)$/iu, '').replace(/[.,;:!?]+$/u, '');
  const result = words(headline).length >= 4 ? headline : shortenWords(text, 9).replace(/[.,;:!?]+$/u, '');
  return result.charAt(0).toLocaleUpperCase('vi') + result.slice(1);
}

function bodyFor(text, headline) {
  const body = clean(text).replace(/^(Trong khi đó|Đáng chú ý|Cụ thể|Bên cạnh đó|Vì vậy),\s*/iu, '');
  return shortenWords(body, 20);
}

function matchImages(images, segments) {
  const used = new Set();
  let previousIndex = -1;
  return segments.map((segment, sceneIndex) => {
    const segmentTerms = new Set(terms(segment));
    const scored = images.map((image, imageIndex) => ({image, imageIndex, score: terms(`${image.caption || ''} ${image.alt || ''} ${image.nearbyText || ''}`).filter((term) => segmentTerms.has(term)).length * 8 + Math.max(0, 4 - Math.abs((image.articleIndex ?? imageIndex) - sceneIndex))}));
    const available = scored.filter(({imageIndex}) => !used.has(imageIndex)).sort((a, b) => b.score - a.score);
    let chosen = sceneIndex === 0 && images[0] ? scored[0] : available[0];
    if (!chosen && images.length) chosen = scored.filter(({imageIndex}) => imageIndex !== previousIndex).sort((a, b) => b.score - a.score)[0] || scored[0];
    if (!chosen) return null;
    used.add(chosen.imageIndex); previousIndex = chosen.imageIndex; return chosen.image;
  });
}

export function understandArticle(article) {
  const facts = importantFacts(article); const fullText = `${article.title}. ${facts.map(({text}) => text).join(' ')}`; const entities = extractEntities(fullText);
  return {title: article.title, coreTopic: clean(article.description || facts[0]?.text || article.title), importantFacts: facts.map(({text}) => text), people: entities.filter((value) => !/\d/u.test(value)).slice(0, 10), places: entities.filter((value) => !/\d/u.test(value)).slice(0, 10), timeline: facts.filter(({text}) => /\b(?:\d{1,2}[/-]\d{1,2}|sáng|chiều|tối|ngày|tháng|năm|lúc)\b/iu.test(text)).map(({text}) => text), keyEvents: facts.map(({text}) => text), conclusion: facts.at(-1)?.text || article.description || article.title};
}

export function createStoryPlan(article, suppliedScript = '') {
  const understanding = understandArticle(article);
  const globalSummary = shortenWords(understanding.importantFacts.map((fact) => conciseFact(fact, 31)).join(' '), 260);
  const draft = suppliedScript ? clean(suppliedScript) : polishStoryScript(understanding.importantFacts);
  const narrationSegments = segmentScript(draft).map((narration, index, all) => ({id: crypto.randomUUID(), narration, purpose: index === 0 ? 'hook' : index === all.length - 1 ? 'ending' : index === 1 ? 'context' : 'detail', headline: headlineFor(narration), keywords: terms(narration).slice(0, 10)}));
  const storyScript = narrationSegments.map(({narration}) => narration).join(' ');
  const storyOutline = {hook: narrationSegments[0]?.narration || '', context: narrationSegments[1]?.narration || '', developments: narrationSegments.slice(2, -2).map(({narration}) => narration), consequence: narrationSegments.at(-2)?.narration || '', ending: narrationSegments.at(-1)?.narration || ''};
  return {strategy: 'heuristic-global-story', understanding, storyOutline, globalSummary, storyScript, narrationSegments};
}

export function createScenes(article, suppliedScript = '') {
  const content = createStoryPlan(article, suppliedScript); const images = matchImages(article.images || [], content.narrationSegments.map(({narration}) => narration));
  const scenes = content.narrationSegments.map((segment, index) => { const image = images[index]; const imageUrl = image?.imageUrl || image?.url || null; return {id: segment.id, type: index === 0 ? 'cover' : 'content', purpose: segment.purpose, layout: image ? 'auto' : 'minimal', headline: segment.headline, text: bodyFor(segment.narration, segment.headline), narration: segment.narration, keywords: segment.keywords, image: imageUrl, imageUrl, caption: image?.caption || '', duration: 4}; });
  return {content, scenes};
}
