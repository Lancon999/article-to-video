import * as cheerio from 'cheerio';
import {safeFetch} from './services/safe-fetch.js';

const clean = (value = '') => value.replace(/\s+/g, ' ').trim();
const junkPattern = /(advert|banner|cookie|consent|comment|related|recommend|social|share|newsletter|subscribe|promo|breadcrumb|menu|nav|footer|sidebar|widget|login|sign-in)/i;
const junkTextPattern = /(bạn thấy trải nghiệm|email sẽ được bảo mật|khi gửi, bạn đồng ý|ý kiến của bạn giúp|cảm ơn bạn đã chia sẻ|recaptcha|điều khoản sử dụng|chính sách bảo mật|sign up for|subscribe to|all rights reserved|leave a comment)/i;

function readableText($, node) {
  return clean($(node).find('*').addBack().contents().filter((_, child) => child.type === 'text').map((_, child) => $(child).text()).get().join(' '));
}

function absoluteUrl(value, base) {
  if (!value || /^(data:|blob:|javascript:)/i.test(value)) return null;
  try {
    const parsed = new URL(value, base);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
  } catch { return null; }
}

function bestSrc(element) {
  const sourceSrcset = element.closest('picture').find('source[data-srcset],source[srcset]').last().attr('data-srcset') || element.closest('picture').find('source[srcset]').last().attr('srcset');
  const srcset = element.attr('data-srcset') || element.attr('srcset') || sourceSrcset;
  if (srcset) {
    const candidates = srcset.split(',').map((item) => item.trim().split(/\s+/)).filter((item) => item[0]);
    const weight = (descriptor = '') => descriptor.endsWith('w') ? Number.parseFloat(descriptor) : descriptor.endsWith('x') ? Number.parseFloat(descriptor) * 1000 : 0;
    candidates.sort((a, b) => weight(b[1]) - weight(a[1]));
    if (candidates[0]?.[0]) return candidates[0][0];
  }
  return element.attr('data-original') || element.attr('data-src') || element.attr('data-lazy-src') || element.attr('data-url') || element.attr('data-image') || element.attr('src');
}

function scoreContainer($, element) {
  const node = $(element);
  const textLength = clean(node.text()).length;
  const paragraphCount = node.find('p').length;
  const linkDensity = node.find('a').text().length / Math.max(textLength, 1);
  return textLength + paragraphCount * 180 - linkDensity * textLength * 1.8;
}

function metadata($) {
  let jsonLd = {};
  $('script[type="application/ld+json"]').each((_, node) => {
    try {
      const value = JSON.parse($(node).html());
      const items = Array.isArray(value) ? value : value['@graph'] || [value];
      const article = items.find((item) => /Article|NewsArticle|BlogPosting/i.test(item?.['@type'] || ''));
      if (article && !jsonLd.headline) jsonLd = article;
    } catch { /* Ignore invalid publisher metadata. */ }
  });
  const authorValue = jsonLd.author;
  const author = clean((Array.isArray(authorValue) ? authorValue[0] : authorValue)?.name || $('meta[name="author"]').attr('content') || $('[rel="author"]').first().text());
  const publishedAt = clean(jsonLd.datePublished || $('meta[property="article:published_time"]').attr('content') || $('time[datetime]').first().attr('datetime'));
  return {jsonLd, author, publishedAt};
}

export async function extractArticle(inputUrl) {
  const response = await safeFetch(inputUrl, {
    signal: AbortSignal.timeout(20000),
    headers: {'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', accept: 'text/html,application/xhtml+xml'},
  });
  if (!response.ok) throw new Error(response.status === 403 ? 'This website blocks automatic extraction.' : `Could not fetch this article (HTTP ${response.status}).`);
  if (!(response.headers.get('content-type') || '').includes('text/html')) throw new Error('The URL did not return an HTML article.');
  const html = await response.text();
  if (html.length > 10_000_000) throw new Error('The article page is too large to process safely.');
  const finalUrl = response.url || inputUrl;
  const $ = cheerio.load(html);
  const {jsonLd, author, publishedAt} = metadata($);
  const rawTitle = clean($('meta[property="og:title"]').attr('content') || $('meta[name="twitter:title"]').attr('content') || $('h1').first().text() || jsonLd.headline || $('title').text()) || 'Untitled article';
  const title = rawTitle.replace(/\s*[-|]\s*(?:Báo\s*)?(?:VnExpress|VietnamNet|Dân Trí|Tuổi Trẻ|Thanh Niên).*$/iu, '').trim() || rawTitle;
  const description = clean(jsonLd.description || $('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content'));

  $('script,style,noscript,nav,footer,form,aside,iframe,svg,canvas,button,input').remove();
  $('div[class],div[id],section[class],section[id],ul[class],ul[id],aside[class],aside[id]').each((_, node) => {
    const marker = `${$(node).attr('class') || ''} ${$(node).attr('id') || ''}`;
    if (junkPattern.test(marker) && !$(node).is('article,main,[itemprop="articleBody"]')) $(node).remove();
  });
  const selectors = 'article, [itemprop="articleBody"], main, [role="main"], [class*="article-body"], [class*="article__body"], [class*="detail-content"], [class*="story-body"], [class*="post-content"], [class*="entry-content"], [class*="article"], [class*="content"], [class*="story"]';
  const candidates = $(selectors).toArray().filter((node) => $(node).find('p').length > 0);
  const root = candidates.sort((a, b) => scoreContainer($, b) - scoreContainer($, a))[0] || $('body')[0];
  const paragraphs = [];
  $(root).find('p').each((_, node) => {
    const text = readableText($, node);
    const normalized = text.toLocaleLowerCase();
    if (text.length >= 45 && text.length <= 2500 && !junkPattern.test(text.slice(0, 80)) && !junkTextPattern.test(text) && !paragraphs.some((value) => value.toLocaleLowerCase() === normalized)) paragraphs.push(text);
  });
  if (!paragraphs.length && description) paragraphs.push(description);
  if (!paragraphs.length) throw new Error('No usable article content found. The page may require JavaScript or block automatic extraction.');

  const images = [];
  const pushImage = (src, metadata = {}) => {
    const url = absoluteUrl(src, finalUrl);
    const width = Number(metadata.width || 0); const height = Number(metadata.height || 0);
    if (!url || (width && width < 280) || (height && height < 180) || images.some((image) => image.url === url)) return;
    images.push({url, caption: clean(metadata.caption), alt: clean(metadata.alt), nearbyText: clean(metadata.nearbyText), articleIndex: Number(metadata.articleIndex || 0), width, height});
  };
  const ogImage = jsonLd.image?.url || (Array.isArray(jsonLd.image) ? jsonLd.image[0] : jsonLd.image) || $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content');
  pushImage(ogImage, {caption: title, alt: title, nearbyText: description, articleIndex: 0});
  $(root).find('figure img, picture img, img').each((index, node) => {
    const element = $(node);
    const caption = element.closest('figure').find('figcaption').text() || element.parent().siblings('.caption,.image-caption').text() || element.attr('alt') || element.attr('title');
    const nearbyText = element.closest('figure').prev('p').text() || element.closest('figure').next('p').text() || element.closest('div').prev('p').text();
    pushImage(bestSrc(element), {caption, alt: element.attr('alt'), nearbyText, articleIndex: index, width: element.attr('width'), height: element.attr('height')});
  });
  if (images.length < 2) $('article img, main img, [itemprop="articleBody"] img').each((_, node) => {
    const element = $(node);
    pushImage(bestSrc(element), {caption: element.closest('figure').find('figcaption').text(), alt: element.attr('alt'), width: element.attr('width'), height: element.attr('height')});
  });
  console.log(`[IMAGE DEBUG] article images found: ${images.length} | source: ${new URL(finalUrl).hostname}`);
  return {title, description, body: paragraphs.join('\n\n'), paragraphs: paragraphs.slice(0, 60), images: images.slice(0, 16), mainImage: images[0]?.url || null, source: new URL(finalUrl).hostname.replace(/^www\./, ''), author, publishedAt, url: finalUrl};
}
