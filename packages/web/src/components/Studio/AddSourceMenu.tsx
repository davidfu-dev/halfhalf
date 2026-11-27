/**
 * 「+ 添加材料」入口：粘贴文本（内联区）/ 上传文件（异步 /api/import/jobs）/
 * 网页 URL（/api/import/url,正文抽取后落成生料卡）/ 载入内置英文样例。
 * 拖文件进页面任意位置由外层 DocumentDropSurface 接住,不经此处。
 *
 * 粘贴区给两条明确路径：直接当标准 Markdown 用（零 key,直奔 /api/scene 排版），
 * 或落成生料走 AI 结构化（BYOK）。
 */
import { useRef, useState } from 'react';
import { apiFetch } from '../../api';
import { hasSourcePages, importDocument, unsupportedFileReason } from '../../lib/documentImport';
import { createDemoSource, DEMO_SAMPLE_TITLE } from '../../lib/demoSample';
import { tr, useI18n } from '../../lib/i18n';
import { IconClipboard, IconDoc, IconLink, IconSparkle } from './icons';
import { makeSource, useStudio } from './useStudioStore';
import type { KnowledgeDocument } from '../../types/restructure';

interface UploadingFile {
  name: string;
  progress: number;
  message: string;
  abort: () => void;
}

/** 与旧界面 attachmentSummary 同口径的一行文件概述（存进 source.meta.importSummary） */
function summarize(kind: 'docx' | 'pdf', s: {
  pageCount?: number;
  textPageCount?: number;
  characterCount: number;
  headingCount: number;
  paragraphCount: number;
  tableCount: number;
}): string {
  if (kind === 'pdf') {
    return [
      'PDF',
      tr(`${s.pageCount ?? 0} pages`, `${s.pageCount ?? 0} 页`),
      tr(`${s.characterCount.toLocaleString()} chars`, `${s.characterCount.toLocaleString()} 字`),
    ].join(' · ');
  }
  return [
    'Word',
    tr(`${s.headingCount} headings`, `${s.headingCount} 个标题`),
    tr(`${s.paragraphCount} paragraphs`, `${s.paragraphCount} 段`),
    s.tableCount ? tr(`${s.tableCount} tables`, `${s.tableCount} 个表格`) : null,
    tr(`${s.characterCount.toLocaleString()} chars`, `${s.characterCount.toLocaleString()} 字`),
  ]
    .filter(Boolean)
    .join(' · ');
}

function fileToDataUri(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function AddSourceMenu() {
  const { state, dispatch } = useStudio();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'paste' | 'url' | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [urlText, setUrlText] = useState('');
  const [fetching, setFetching] = useState(false);
  // 异步导入：进度 + 取消（大 PDF 的原页保真要十几秒，不能只显示「导入中…」）
  const [uploading, setUploading] = useState<UploadingFile[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const closeAll = () => {
    setOpen(false);
    setMode(null);
  };

  /** 零 key 路径：粘贴内容本身就是标准 Markdown，直接标 converted 进排版 */
  const addPasteAsMarkdown = () => {
    const text = pasteText;
    if (!text.trim()) return;
    dispatch({
      type: 'add_source',
      source: makeSource({
        kind: 'paste',
        raw: text,
        markdown: text,
        status: 'converted',
        importSummary: t('Pasted Markdown · Ready for PDF Solver', '粘贴 Markdown · 可直接排版'),
      }),
    });
    setPasteText('');
    closeAll();
  };

  /** BYOK 路径：落成生料，之后由 AI 结构化（或用户手动跳过 AI） */
  const addPasteAsRaw = () => {
    const text = pasteText;
    if (!text.trim()) return;
    dispatch({
      type: 'add_source',
      source: makeSource({
        kind: 'paste',
        raw: text,
        status: 'raw',
        importSummary: t('Raw notes · Needs AI structurize', '生料 · 待 AI 结构化'),
      }),
    });
    setPasteText('');
    closeAll();
  };

  /** 内置英文样例：已有同名且启用的样例就不重复塞，否则追加一份新的 */
  const loadDemoSample = () => {
    const existing = state.sources.find(
      (s) => s.enabled && s.title === DEMO_SAMPLE_TITLE && s.status === 'converted'
    );
    if (existing) {
      dispatch({ type: 'edit_source', id: existing.id });
    } else {
      dispatch({ type: 'add_source', source: createDemoSource() });
    }
    closeAll();
  };

  /** 网页 URL → /api/import/url（SSRF/大小/超时闸在服务端）→ 生料卡（可再走 AI 转换） */
  const addUrl = async () => {
    const url = urlText.trim();
    if (!url || fetching) return;
    setFetching(true);
    try {
      const resp = await apiFetch('/api/import/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        markdown?: string;
        summary?: { originalName: string; characterCount: number; sourceUrl?: string };
        error?: string;
      };
      if (!resp.ok || !data.markdown || !data.summary) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      dispatch({
        type: 'add_source',
        source: makeSource({
          kind: 'url',
          raw: data.markdown,
          title: data.summary.originalName,
          importSummary: [
            t('Web page', '网页'),
            t(
              `${data.summary.characterCount.toLocaleString()} chars`,
              `${data.summary.characterCount.toLocaleString()} 字`
            ),
            data.summary.sourceUrl ? new URL(data.summary.sourceUrl).hostname : null,
          ]
            .filter(Boolean)
            .join(' · '),
        }),
      });
      setUrlText('');
      closeAll();
    } catch (e) {
      setErrors((cur) => [
        ...cur,
        t(
          `Web fetch failed: ${e instanceof Error ? e.message : String(e)}`,
          `网页抓取失败：${e instanceof Error ? e.message : String(e)}`
        ),
      ]);
    } finally {
      setFetching(false);
    }
  };

  const handleFiles = async (files: File[]) => {
    closeAll();
    for (const file of files) {
      // 图片：转 data URI 直接就是合法 Markdown，免 AI（与旧界面「图片直接插入」同口径）
      if (file.type.startsWith('image/')) {
        try {
          const uri = await fileToDataUri(file);
          const md = `![${file.name}](${uri})`;
          dispatch({
            type: 'add_source',
            source: makeSource({
              kind: 'file',
              raw: md,
              markdown: md,
              status: 'converted',
              title: file.name,
              importSummary: t(
                `Image · ${Math.round(file.size / 1024)} KB`,
                `图片 · ${Math.round(file.size / 1024)} KB`
              ),
            }),
          });
        } catch {
          setErrors((cur) => [
            ...cur,
            t(`${file.name}: failed to read the image`, `${file.name}：图片读取失败`),
          ]);
        }
        continue;
      }
      const unsupported = unsupportedFileReason(file.name);
      if (unsupported) {
        setErrors((cur) => [...cur, `${file.name}: ${unsupported}`]);
        continue;
      }
      const controller = new AbortController();
      setUploading((cur) => [
        ...cur,
        {
          name: file.name,
          progress: 0,
          message: t('Queued for parsing', '已进入解析队列'),
          abort: () => controller.abort(),
        },
      ]);
      const outcome = await importDocument(file, {
        signal: controller.signal,
        onProgress: (progress) =>
          setUploading((cur) =>
            cur.map((item) =>
              item.name === file.name
                ? { ...item, progress: progress.progress, message: progress.message }
                : item
            )
          ),
      });
      setUploading((cur) => cur.filter((item) => item.name !== file.name));
      if (!outcome.ok) {
        // 用户自己按的取消不算错误，不往错误区堆红字
        if (!outcome.cancelled) setErrors((cur) => [...cur, `${file.name}: ${outcome.error}`]);
        continue;
      }
      // 保真页文档按图片口径豁免转换(内容本体是页图,AI 转换会毁掉它)
      const faithful = hasSourcePages(outcome.markdown);
      dispatch({
        type: 'add_source',
        source: makeSource({
          kind: 'file',
          raw: outcome.markdown,
          ...(faithful ? { markdown: outcome.markdown, status: 'converted' as const } : {}),
          title: outcome.summary.originalName.replace(/\.(docx|pdf)$/i, ''),
          importSummary: summarize(outcome.summary.kind as 'docx' | 'pdf', outcome.summary),
          // PDF 才有知识节点；带上它右栏「重点规划」才能用（会话内，不落盘）
          knowledge: outcome.knowledge as KnowledgeDocument | undefined,
        }),
      });
    }
  };

  return (
    <div className="hh-add-menu">
      <button type="button" className="btn btn-primary hh-add-trigger" onClick={() => setOpen((v) => !v)}>
        {t('+ Add Source', '＋ 添加材料')}
      </button>
      {open && mode === null && (
        <div className="hh-add-options">
          <button type="button" onClick={() => setMode('paste')}>
            <IconClipboard /> {t('Paste Text / Markdown', '粘贴文本')}{' '}
            <small>{t('(slides, chat logs, any raw notes)', '（课件/聊天记录/任意生料）')}</small>
          </button>
          <button type="button" onClick={() => inputRef.current?.click()}>
            <IconDoc /> {t('Upload File', '上传文件')}{' '}
            <small>{t('(.docx / text PDF / image)', '（.docx / 文字型 PDF / 图片）')}</small>
          </button>
          <button type="button" onClick={() => setMode('url')}>
            <IconLink /> {t('Import Web URL', '网页 URL')}{' '}
            <small>
              {t(
                '(extracts body text; JS-rendered pages may fail)',
                '（抓取正文,动态渲染页可能抓不到）'
              )}
            </small>
          </button>
          <button type="button" onClick={loadDemoSample}>
            <IconSparkle size={13} /> {t('Load Demo Sample', '载入示例文档')}{' '}
            <small>{t('(built-in English reference, no key)', '（内置英文样例，无需 key）')}</small>
          </button>
        </div>
      )}
      {mode === 'paste' && (
        <div className="hh-paste-modal" style={{ marginTop: 8 }}>
          <textarea
            autoFocus
            rows={6}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={t(
              'Paste your material here — Markdown is welcome but not required',
              '把原始材料粘到这里——不需要是 Markdown'
            )}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={addPasteAsMarkdown}
              disabled={!pasteText.trim()}
              title={t(
                'Treat the pasted text as standard Markdown and go straight to the PDF solver (no API key)',
                '把粘贴内容直接当作标准 Markdown 进排版（不需要 API key）'
              )}
            >
              {t('Add as Ready Markdown (No Key)', '直接作为 Markdown 添加（无需 Key）')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={addPasteAsRaw}
              disabled={!pasteText.trim()}
              title={t(
                'Keep it as raw notes and let AI structurize it (requires your own API key)',
                '保留为生料，由 AI 结构化（需要你自己的 API key）'
              )}
            >
              {t('Add Raw Notes (AI Structurize · BYOK)', '添加生料（AI 结构化 · BYOK）')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={closeAll}>
              {t('Cancel', '取消')}
            </button>
          </div>
        </div>
      )}
      {mode === 'url' && (
        <div style={{ marginTop: 8 }}>
          <input
            autoFocus
            type="url"
            className="hh-url-input"
            value={urlText}
            onChange={(e) => setUrlText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void addUrl();
            }}
            placeholder={t(
              'https://… (public page; for login-only or JS-rendered pages, copy the text and paste it)',
              'https://…（公开网页;需登录/纯脚本渲染的页面请直接复制文字粘贴）'
            )}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <button type="button" className="btn btn-primary" onClick={() => void addUrl()} disabled={fetching || !urlText.trim()}>
              {fetching ? t('Fetching…', '抓取中…') : t('Fetch Page', '抓取网页')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={closeAll} disabled={fetching}>
              {t('Cancel', '取消')}
            </button>
          </div>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".docx,.pdf,image/*"
        hidden
        onChange={(e) => {
          void handleFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {uploading.map((item) => (
        <div key={item.name} className="hh-upload-progress">
          <div className="hh-upload-line">
            <span className="text-muted" title={item.name}>
              {item.name} · {item.message}
            </span>
            <button type="button" className="text-muted" onClick={() => item.abort()}>
              {t('Cancel', '取消')}
            </button>
          </div>
          <span
            className="hh-upload-bar"
            role="progressbar"
            aria-valuenow={item.progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${item.progress}%` }} />
          </span>
        </div>
      ))}
      {errors.map((msg, i) => (
        <div key={i} className="hh-msg-err" style={{ fontSize: 12, marginTop: 6 }}>
          {msg}{' '}
          <button
            type="button"
            style={{ border: 'none', background: 'none', cursor: 'pointer' }}
            className="text-muted"
            onClick={() => setErrors((cur) => cur.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
