import { tr } from './i18n';
import MarkdownIt from 'markdown-it';
const md = new MarkdownIt({ html: false, linkify: false, breaks: true });
// Chat/file content is untrusted. Never fetch an image or render raw HTML from it.
md.renderer.rules.image = (tokens, i) =>
  md.utils.escapeHtml(tr('[图片：{0}]', tokens[i].content || tr('未命名')));
md.renderer.rules.link_open = (tokens, i, opts, env, renderer) => {
  const t = tokens[i],
    href = t.attrGet('href') || '';
  if (!/^https?:\/\//i.test(href)) t.attrSet('href', '#');
  t.attrSet('rel', 'noopener noreferrer');
  t.attrSet('target', '_blank');
  return renderer.renderToken(tokens, i, opts);
};
export const renderMarkdown = (source: string) => md.render(source);
