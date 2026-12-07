const { test, expect } = require('@playwright/test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');

async function openConversationFixture(page) {
  const root = path.resolve(__dirname, '..');
  const assets = new Map([
    ['/c/fixture', path.join(__dirname, 'browser-fixture.html')],
    ...['content.js', 'styles.css', 'src/shared.js', 'src/source-adapters.js', 'src/sidebar.js', 'src/conversation.js', 'src/navigation.js', 'src/active-tracker.js']
      .map((name) => [`/${name}`, path.join(root, name)])
  ]);
  await page.route('https://chatgpt.com/**', async (route) => {
    const file = assets.get(new URL(route.request().url()).pathname);
    if (!file) return route.fulfill({ status: 404, body: '' });
    await route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'application/javascript' });
  });
  await page.goto('https://chatgpt.com/c/fixture');
}

test('conversation-id roots support attachment-only prompts and late source attributes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const root = document.getElementById('thread');
    root.id = 'current-transcript';
    root.innerHTML = `<div data-turn-key="attachment-turn">
      <div class="group/user-message" data-chatgpt-search-unit-key="file:user" data-chatgpt-search-message-ids="file-id"><button>notes.txt</button></div>
      <div data-chatgpt-search-unit-key="file:assistant" data-chatgpt-search-message-ids="answer-id answer-id">
        <h4 data-conversation-role="assistant">Assistant</h4>
        <div data-message-author-role="assistant"><h2 id="answer-heading">Attachment analysis</h2><p style="height:1600px">Body</p></div>
        <button><h2>Toolbar heading</h2></button>
      </div></div>`;
    history.pushState({}, '', '/c/uuid-root');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(0);
  // These attributes can arrive after the message children, without childList changes.
  await page.locator('#current-transcript').evaluate((root) => {
    root.setAttribute('data-chatgpt-conversation-selection-target', 'anonymized-conversation-id');
    root.setAttribute('data-thread-find-target', 'conversation');
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Attachment analysis']);
  await expect(page.locator('.toc-group-prompt')).toHaveText('');
  await page.locator('.toc-item').click();
  await expect(page.locator('.toc-item')).toHaveClass(/active/);
  // Reuse the same element for a different conversation: discard cached entries.
  await page.locator('#current-transcript').evaluate((root) => {
    root.setAttribute('data-chatgpt-conversation-selection-target', 'next-conversation-id');
    root.innerHTML = '<div data-turn-key="next-turn"><div data-message-author-role="assistant"><h2>Next conversation</h2></div></div>';
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Next conversation']);
  expect(errors).toEqual([]);
});

test('late role markers and prompts recover without dropping distinct responses in one turn', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').innerHTML = `<div data-turn-key="shared-turn">
      <div id="late-answer" data-chatgpt-search-unit-key="answer" data-chatgpt-search-message-ids="answer-1">
        <h4 id="late-role">Assistant</h4><h2>First answer</h2>
      </div></div>`;
    history.pushState({}, '', '/c/late-messages');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(0);
  await page.locator('#late-role').evaluate((role) => role.setAttribute('data-conversation-role', 'assistant'));
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['First answer']);
  await page.evaluate(() => {
    const answer = document.getElementById('late-answer');
    answer.insertAdjacentHTML('beforebegin', '<div data-chatgpt-search-unit-key="late:user" data-chatgpt-search-message-ids="late-user"><div data-message-author-role="user"><div class="whitespace-pre-wrap" id="late-prompt-body"></div></div></div>');
  });
  await page.locator('#late-prompt-body').evaluate((body) => body.append('Recovered prompt'));
  await expect(page.locator('.toc-group-prompt')).toHaveText(['Recovered prompt']);
  await page.evaluate(() => {
    const answer = document.getElementById('late-answer');
    answer.insertAdjacentHTML('afterend', '<div data-chatgpt-search-unit-key="answer-2" data-chatgpt-search-message-ids="answer-2"><h4 data-conversation-role="assistant">Assistant</h4><h2>Second answer</h2></div>');
  });
  await expect(page.locator('.toc-group-prompt')).toHaveText(['Recovered prompt', 'Recovered prompt']);
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['First answer', 'Second answer']);
  // A remount with the same message id replaces the old group instead of duplicating it.
  await page.locator('#late-answer').evaluate((answer) => {
    const replacement = answer.cloneNode(true);
    replacement.querySelector('h2').textContent = 'Remounted first answer';
    answer.replaceWith(replacement);
  });
  await expect(page.locator('.toc-group')).toHaveCount(2);
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Remounted first answer', 'Second answer']);
  expect(errors).toEqual([]);
});

test('editor outlines update during continuous edits and discover late editor attributes', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').innerHTML = `<div data-turn-key="draft-turn">
      <div data-message-author-role="user"><div class="whitespace-pre-wrap">Edit this draft</div></div>
      <div data-message-author-role="assistant"><section class="group/writing-block-surface">
        <div id="late-copy"><div id="live-draft"><p>Draft opening</p><p><strong id="live-section">1. Draft section</strong></p></div></div>
      </section></div></div>`;
    history.pushState({}, '', '/c/continuous-editor');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-item')).toHaveCount(0);
  await page.locator('#late-copy').evaluate((copy) => copy.setAttribute('data-markdown-copy-content', ''));
  await page.locator('#live-draft').evaluate((draft) => draft.classList.add('ProseMirror'));
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Draft opening', '1. Draft section']);
  await page.evaluate(() => {
    let sequence = 0;
    globalThis.__draftInterval = setInterval(() => {
      document.getElementById('live-section').firstChild.data = `1. Live section ${++sequence}`;
    }, 25);
  });
  try {
    // The stream remains active throughout this assertion. A trailing debounce
    // would never publish the new outline and would time out here.
    await expect(page.locator('.toc-item .toc-text').last()).toHaveText(/^1\. Live section \d+$/);
  } finally {
    await page.evaluate(() => clearInterval(globalThis.__draftInterval));
  }
  await page.locator('#live-section').evaluate((section) => { section.textContent = '1. Final section'; });
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Draft opening', '1. Final section']);
  expect(errors).toEqual([]);
});

test('branched local conversations outline inert raw writing blocks without changing their text', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const old = document.getElementById('thread');
    const hiddenCopy = old.cloneNode(true);
    hiddenCopy.removeAttribute('id');
    hiddenCopy.hidden = true;
    hiddenCopy.setAttribute('data-chatgpt-conversation-selection-target', 'local-chatgpt:old-branch');
    hiddenCopy.setAttribute('data-thread-find-target', 'conversation');
    old.before(hiddenCopy);
    old.removeAttribute('id');
    old.setAttribute('data-chatgpt-conversation-selection-target', 'local-chatgpt:active-branch');
    old.setAttribute('data-thread-find-target', 'conversation');
    old.setAttribute('data-app-action-timeline-scroll', '');
    old.style.cssText = 'position:fixed;top:40px;left:0;width:800px;height:500px;overflow-y:auto';
    old.innerHTML = `<div data-turn-key="raw-turn">
      <div class="group/user-message" data-chatgpt-search-unit-key="raw:user" data-chatgpt-search-message-ids="raw-file"><button>notes.txt</button></div>
      <div data-chatgpt-search-unit-key="raw:assistant" data-chatgpt-search-message-ids="raw-answer">
        <h4 data-conversation-role="assistant">Assistant</h4>
        <div inert><section data-oai-writing-block-surface class="group/writing-block-surface">
          <header>Writing controls</header><div id="raw-draft" data-markdown-copy-content style="white-space:pre-wrap;line-height:24px"></div>
        </section></div>
        <button><section data-oai-writing-block-surface><div data-markdown-copy-content># Preview</div></section></button>
        <div data-composer-markdown><section data-oai-writing-block-surface><div data-markdown-copy-content># Composer</div></section></div>
        <div style="height:800px"></div>
      </div></div>`;
    document.getElementById('raw-draft').textContent = ['Meeting notes', '# Summary', 'Body\n'.repeat(50),
      '```md', '# Code example', '```', '## Lower section', 'Body\n'.repeat(50), '# Closing', 'End'].join('\n');
    globalThis.__rawOriginal = document.getElementById('raw-draft').textContent;
    history.pushState({}, '', '/g/project/c/local-chatgpt%3Aactive-branch');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Meeting notes', 'Summary', 'Lower section', 'Closing']);
  const summary = page.locator('.toc-item').filter({ hasText: /^Summary$/ });
  await summary.locator('.toc-collapse-icon').click();
  await expect(page.locator('.toc-item').filter({ hasText: /^Lower section$/ })).toBeHidden();
  await summary.locator('.toc-collapse-icon').click();
  for (const label of ['Closing', 'Summary', 'Lower section']) {
    await page.locator('.toc-item').filter({ hasText: new RegExp(`^${label}$`) }).click();
    await expect.poll(() => page.evaluate((label) => {
      const owner = document.getElementById('raw-draft');
      const descriptor = TOCNavigator.parseMarkdownHeadings(owner.textContent).find((h) => h.text === label);
      const range = document.createRange();
      range.setStart(owner.firstChild, descriptor.start);
      range.setEnd(owner.firstChild, descriptor.end);
      const scroller = owner.closest('[data-app-action-timeline-scroll]');
      return Math.abs(range.getBoundingClientRect().top - scroller.getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight));
    }, label)).toBeLessThanOrEqual(2);
  }
  expect(await page.locator('#raw-draft').evaluate((owner) => owner.textContent === globalThis.__rawOriginal && owner.childNodes.length === 1)).toBe(true);
  // In-place updates and a same-text remount must rebuild live ranges and keep levels stable.
  await page.locator('#raw-draft').evaluate((owner) => { owner.firstChild.data = owner.textContent.replace('## Lower section', '## Edited section'); });
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Meeting notes', 'Summary', 'Edited section', 'Closing']);
  await page.locator('#raw-draft').evaluate((owner) => { owner.textContent = owner.textContent; });
  await expect(page.locator('.toc-item').nth(2)).toHaveClass(/toc-h3/);
  await page.locator('#raw-draft').evaluate((owner) => {
    const rich = document.createElement('div');
    rich.className = 'ProseMirror';
    rich.innerHTML = '<h1>Rich document</h1><h2>Rich section</h2>';
    owner.closest('[inert]').removeAttribute('inert');
    owner.replaceChildren(rich);
  });
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Rich document', 'Rich section']);
  expect(errors).toEqual([]);
});

test('partial writing revisions retain collapsed original outlines and expand them before navigation', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const root = document.getElementById('thread');
    root.setAttribute('data-app-action-timeline-scroll', '');
    root.style.cssText = 'position:fixed;top:40px;left:0;width:800px;height:500px;overflow-y:auto';
    root.innerHTML = `<div data-turn-key="original-turn">
      <div data-message-author-role="user"><button>notes.txt</button></div>
      <div data-message-author-role="assistant"><section data-oai-writing-block-surface id="original-card">
        <header>Original document</header><div id="original-region"><div data-markdown-copy-content><div class="ProseMirror" contenteditable="false">
          <h1>Original title</h1><h2>Original summary</h2><p style="height:1200px">Original body</p><h2 id="original-lower">Original details</h2><p style="height:800px">End</p>
        </div></div></div><button id="original-disclosure" aria-controls="original-region" aria-expanded="true">Expand original</button>
      </section></div></div>`;
    document.getElementById('original-disclosure').addEventListener('click', (event) => {
      const region = document.getElementById('original-region');
      region.removeAttribute('inert');
      region.removeAttribute('aria-hidden');
      region.style.cssText = '';
      region.replaceChildren(...[...region.childNodes].map((node) => node.cloneNode(true)));
      event.currentTarget.setAttribute('aria-expanded', 'true');
    });
    history.pushState({}, '', '/c/partial-revision');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group').first().locator('.toc-text')).toHaveText(['Original title', 'Original summary', 'Original details']);
  await page.evaluate(() => {
    const region = document.getElementById('original-region');
    region.setAttribute('inert', '');
    region.setAttribute('aria-hidden', 'true');
    region.style.cssText = 'max-height:96px;overflow:hidden';
    document.getElementById('original-disclosure').setAttribute('aria-expanded', 'false');
    document.getElementById('thread').insertAdjacentHTML('beforeend', `<div data-turn-key="revision-turn">
      <div data-message-author-role="user"><div class="whitespace-pre-wrap">Revise the selected paragraph</div></div>
      <div data-message-author-role="assistant"><section data-oai-writing-block-surface>
        <div data-markdown-copy-content><div class="ProseMirror"><h1>Revised title</h1><h2>Revised section</h2><p style="height:1200px">Revised body</p></div></div>
        <button><h2>Preview control</h2></button>
        <div aria-hidden="true"><h2>Unrelated hidden heading</h2></div>
      </section></div></div>`);
  });
  await expect(page.locator('.toc-group')).toHaveCount(2);
  await expect(page.locator('.toc-group').first().locator('.toc-text')).toHaveText(['Original title', 'Original summary', 'Original details']);
  await expect(page.locator('.toc-group').last().locator('.toc-text')).toHaveText(['Revised title', 'Revised section']);
  const oldDetails = page.locator('.toc-item').filter({ hasText: /^Original details$/ });
  await oldDetails.click();
  await expect(page.locator('#original-disclosure')).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => page.locator('#original-lower').evaluate((heading) => Math.abs(
    heading.getBoundingClientRect().top - document.getElementById('thread').getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight)
  ))).toBeLessThanOrEqual(2);
  await expect(page.locator('.toc-group').first().locator('.toc-text')).toHaveText(['Original title', 'Original summary', 'Original details']);
  expect(errors).toEqual([]);
});

test('committed writing revisions keep ChatGPT’s accent until the editor clears their markers', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('body')).toHaveClass(/\bchatgpt-toc-wide\b/);
  await page.addStyleTag({ content: `
    #revision-editor { color: rgb(30, 30, 30); --oai-wb-accent: rgb(5, 112, 210); }
    #revision-editor [data-me-role="sugg"] { color: var(--oai-wb-accent); }
    #revision-editor [data-me-role="sugg"] [data-me-change="delta"] { color: inherit; }
    #revision-editor [data-me-role="orig"] [data-me-change="delta"] { color: rgb(150, 40, 40); }
    #revision-editor [data-magic-edit-committed-preview="true"] { animation: native-revision-fade 1s ease-out 2s forwards; }
    @keyframes native-revision-fade { to { color: inherit; } }
  ` });
  const editor = page.locator('#revision-editor');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <section id="revision-editor" role="dialog">
        <div class="ProseMirror" contenteditable="true">
          <p id="revision-previous" data-me-role="sugg" data-magic-edit-committed-preview="true">
            <span id="revision-unmodified">Existing text</span> <span id="revision-delta" data-me-change="delta">Revised text</span>
          </p>
          <p id="revision-next">Next paragraph</p>
          <p data-me-role="orig"><span id="revision-preview" data-me-change="delta">Pending change</span></p>
        </div>
      </section>
    `);
  });
  const finishNativeFade = () => editor.evaluate((element) => {
    element.getAnimations({ subtree: true }).find((animation) => animation.animationName === 'native-revision-fade').finish();
  });
  await finishNativeFade();
  await expect(editor.locator('#revision-delta')).toHaveCSS('color', 'rgb(5, 112, 210)');
  await expect(editor.locator('#revision-unmodified')).toHaveCSS('color', 'rgb(30, 30, 30)');
  await expect(editor.locator('#revision-preview')).toHaveCSS('color', 'rgb(150, 40, 40)');

  await editor.evaluate((element) => {
    const previous = element.querySelector('#revision-previous');
    previous.removeAttribute('data-magic-edit-committed-preview');
    previous.removeAttribute('data-me-role');
    const next = element.querySelector('#revision-next');
    next.setAttribute('data-magic-edit-committed-preview', 'true');
    next.setAttribute('data-me-role', 'sugg');
    element.style.setProperty('--oai-wb-accent', 'rgb(122, 188, 254)');
  });
  await finishNativeFade();
  await expect(editor.locator('#revision-delta')).toHaveCSS('color', 'rgb(30, 30, 30)');
  await expect(editor.locator('#revision-delta')).toHaveText('Revised text');
  await expect(editor.locator('#revision-next')).toHaveCSS('color', 'rgb(122, 188, 254)');
});

test('assistant writing highlights survive native span removal and clear on the next edit', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('body')).toHaveClass(/\bchatgpt-toc-wide\b/);
  const mount = (word) => page.evaluate((text) => {
    document.body.insertAdjacentHTML('beforeend', `
      <section data-writing-block-expanded style="--color-text-info: rgb(1, 105, 204)">
        <div class="writing-block-editor">
          <div role="textbox" class="ProseMirror" contenteditable="true" data-revision-fixture>
            <p>The sample is <span class="text-info">${text}</span>.</p>
          </div>
        </div>
      </section>
    `);
  }, word);
  const editor = page.locator('[data-revision-fixture][contenteditable="true"]');
  const retained = () => page.evaluate(() => {
    const highlight = CSS.highlights.get('chatgpt-toc-writing-revision');
    return highlight ? [...highlight].map((range) => range.toString()) : [];
  });
  const fade = (locator) => locator.locator('.text-info').evaluate((span) => {
    span.className = 'text-inherit transition-colors duration-relaxed ease-basic motion-reduce:transition-none';
  });
  const unwrap = (locator) => locator.locator('.transition-colors').evaluate((span) => {
    const paragraph = span.parentElement;
    span.replaceWith(...span.childNodes);
    paragraph.normalize();
  });

  await mount('blue');
  await expect.poll(retained).toEqual([]);
  await fade(editor);
  await expect.poll(retained).toEqual(['blue']);
  await unwrap(editor);
  await expect.poll(retained).toEqual(['blue']);
  await expect(editor).toHaveText('The sample is blue.');

  await editor.locator('p').evaluate((paragraph) => paragraph.replaceWith(paragraph.cloneNode(true)));
  await expect.poll(retained).toEqual(['blue']);
  await editor.evaluate((element) => element.setAttribute('contenteditable', 'false'));
  await mount('green');
  await expect.poll(retained).toEqual([]);
  await fade(editor);
  await unwrap(editor);
  await expect.poll(retained).toEqual(['green']);
  await editor.evaluate((element) => {
    element.firstElementChild.textContent = 'The sample is green now.';
    element.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await expect.poll(retained).toEqual([]);
  await expect(editor).toHaveText('The sample is green now.');
});

test('assistant writing highlights follow the same revision between inline and expanded editors', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('body')).toHaveClass(/\bchatgpt-toc-wide\b/);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <article data-dil-message-id="earlier">
        <div data-client-defined-widget="writing_block" data-id="58316">
          <div data-oai-writing-block-surface>
            <div class="writing-block-editor"><div class="ProseMirror" contenteditable="false">
              <p>The sample box is teal.</p>
            </div></div>
          </div>
        </div>
      </article>
      <article data-dil-message-id="latest">
        <div data-client-defined-widget="writing_block" data-id="58316">
          <div data-oai-writing-block-surface></div>
        </div>
      </article>
      <section data-writing-block-expanded="fixture&#10;turn&#10;58316">
        <div class="writing-block-editor"><div class="ProseMirror" contenteditable="true">
          <p>The sample box is <span class="text-info">teal</span>.</p>
        </div></div>
      </section>
    `);
  });
  const expanded = page.locator('[data-writing-block-expanded]');
  const retained = () => page.evaluate(() =>
    [...(CSS.highlights.get('chatgpt-toc-writing-revision') || [])].map((range) => {
      const root = range.startContainer.parentElement;
      return { text: range.toString(), expanded: !!root.closest('[data-writing-block-expanded]'),
        revision: root.closest('[data-dil-message-id]')?.getAttribute('data-dil-message-id') || null };
    }));
  await expanded.locator('.text-info').evaluate((span) => {
    span.className = 'text-inherit transition-colors duration-relaxed ease-basic motion-reduce:transition-none';
  });
  await expect.poll(retained).toEqual([{ text: 'teal', expanded: true, revision: null }]);
  await expanded.locator('p').evaluate((paragraph) => { paragraph.textContent = 'The sample box is teal.'; });
  await expect.poll(retained).toEqual([{ text: 'teal', expanded: true, revision: null }]);

  await expanded.evaluate((element) => {
    const inline = document.querySelector('[data-dil-message-id="latest"] [data-oai-writing-block-surface]');
    inline.append(element.firstElementChild);
    element.remove();
  });
  await expect.poll(retained).toEqual([{ text: 'teal', expanded: false, revision: 'latest' }]);
  await page.locator('[data-dil-message-id="latest"] [data-oai-writing-block-surface]').evaluate((inline) => {
    const panel = document.createElement('section');
    panel.setAttribute('data-writing-block-expanded', 'fixture\nturn\n58316');
    panel.append(inline.firstElementChild);
    document.body.append(panel);
  });
  await expect.poll(retained).toEqual([{ text: 'teal', expanded: true, revision: null }]);

  await expanded.evaluate((panel) => {
    const latest = document.querySelector('[data-dil-message-id="latest"]');
    latest.setAttribute('data-dil-message-id', 'next');
    const inline = latest.querySelector('[data-oai-writing-block-surface]');
    inline.append(panel.firstElementChild.cloneNode(true));
    panel.remove();
  });
  await expect.poll(retained).toEqual([]);
});

test('browser fixture completes its anonymized conversation checks', async ({ page }) => {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await openConversationFixture(page);

  const results = page.locator('#results');
  await expect(results).toHaveClass(/\b(pass|fail)\b/, { timeout: 10_000 });
  const output = await results.innerText();
  expect(output, output).toMatch(/^ALL \d+ BROWSER TESTS PASSED/);
  await expect(results).toHaveClass(/\bpass\b/);
  await expect(page).toHaveTitle(/PASS - Prompt Outline Navigator browser fixture/);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('resizing saves width and hover previews allow navigation without resizing the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    globalThis.__tocWrites = [];
    globalThis.chrome = { storage: { local: {
      get: async () => ({ sidebarVisible: true, ...JSON.parse(sessionStorage.getItem('toc-prefs') || '{}') }),
      set: async (value) => {
        globalThis.__tocWrites.push(value);
        sessionStorage.setItem('toc-prefs', JSON.stringify({ ...JSON.parse(sessionStorage.getItem('toc-prefs') || '{}'), ...value }));
      }
    } } };
  });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => { globalThis.__tocWrites = []; });
  const sidebar = page.locator('#chatgpt-toc-sidebar');
  const handle = page.locator('.toc-resize-handle');
  const width = () => sidebar.evaluate((e) => e.getBoundingClientRect().width);
  const appWidth = () => page.locator('#app').evaluate((e) => e.getBoundingClientRect().width);
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + 3, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 117, box.y + 200, { steps: 8 });
  await page.mouse.up();
  expect(await width()).toBe(320);
  await expect.poll(appWidth).toBe(960);
  expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual([{ sidebarWidth: 320 }]);
  // A canceled drag must restore the saved width without writing it again.
  const resized = await handle.boundingBox();
  await page.mouse.move(resized.x + 3, resized.y + 200);
  await page.mouse.down();
  await page.mouse.move(resized.x - 47, resized.y + 200, { steps: 4 });
  await handle.press('Escape');
  await page.mouse.up();
  expect(await width()).toBe(320);
  expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual([{ sidebarWidth: 320 }]);
  await page.reload();
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  expect(await width()).toBe(320);
  await page.evaluate(() => { globalThis.__tocWrites = []; });
  await handle.dblclick({ position: { x: 3, y: 200 } });
  await expect.poll(width).toBe(200);
  await expect(page.locator('.toc-pin')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual([{ sidebarWidth: 200 }]);
  for (let i = 0; i < 12; i++) await handle.press('ArrowLeft');
  await page.evaluate(() => { globalThis.__tocWrites = []; });
  await page.locator('.toc-pin').click();
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await expect.poll(appWidth).toBe(1280);
  const writes = await page.evaluate(() => globalThis.__tocWrites);
  expect(writes).toEqual([{ sidebarVisible: false }]);
  await page.mouse.move(1256, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await page.mouse.move(1264, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'false');
  await expect.poll(() => sidebar.evaluate((e) => Math.round(e.getBoundingClientRect().left))).toBe(960);
  expect(await appWidth()).toBe(1280);
  await page.locator('.toc-item').first().click();
  await expect(page.locator('.toc-item').first()).toHaveClass(/active/);
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  expect(await appWidth()).toBe(1280);
  expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual(writes);
  // Explicit reopening reserves the saved width again.
  await page.mouse.move(1279, 400);
  await page.locator('.toc-pin').click();
  await expect.poll(appWidth).toBe(960);
  await page.setViewportSize({ width: 300, height: 900 });
  await expect.poll(width).toBe(220);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(width).toBe(320);
  const title = page.locator('#chatgpt-toc-title');
  // Home retains native upward navigation on the boundary and never changes width.
  const homeHandled = await handle.evaluate((e) => {
    const event = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
    e.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(homeHandled).toBe(false);
  await handle.press('Home');
  expect(await width()).toBe(320);
  await title.press('ArrowDown');
  await title.press('Home');
  expect(await sidebar.evaluate((e) => e.getBoundingClientRect().top)).toBe(0);
  expect(await width()).toBe(320);
  await title.press('ArrowDown');
  expect(await sidebar.evaluate((e) => e.getBoundingClientRect().top)).toBe(10);
  await title.dblclick();
  expect(await width()).toBe(320);
  expect(await sidebar.evaluate((e) => e.getBoundingClientRect().top)).toBe(0);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('toc-prefs')).sidebarWidth)).toBe(320);
  await page.reload();
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  expect(await width()).toBe(320);
});

test('hover mode survives boundary and title resets and can be pinned without a floating button', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  const pin = page.locator('.toc-pin');
  const sidebar = page.locator('#chatgpt-toc-sidebar');
  const handle = page.locator('.toc-resize-handle');
  const title = page.locator('#chatgpt-toc-title');
  const pinnedPath = await pin.locator('path').getAttribute('d');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await pin.click();
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#chatgpt-toc-toggle')).toHaveCount(0);
  await page.mouse.move(1279, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'false');
  await expect(pin).toHaveAttribute('aria-label', 'Pin table of contents');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  expect(await pin.locator('path').getAttribute('d')).not.toBe(pinnedPath);
  await handle.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '210');
  await handle.dblclick({ position: { x: 3, y: 200 } });
  await expect(handle).toHaveAttribute('aria-valuenow', '200');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('body')).not.toHaveClass(/\bchatgpt-toc-open\b/);
  await handle.press('ArrowLeft');
  await title.press('ArrowDown');
  await title.dblclick();
  await expect(handle).toHaveAttribute('aria-valuenow', '210');
  await expect.poll(() => sidebar.evaluate((e) => e.getBoundingClientRect().top)).toBe(0);
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.move(1279, 400);
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect(await pin.locator('path').getAttribute('d')).toBe(pinnedPath);
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'false');
});

test('title dragging temporarily moves the sidebar without changing its reserved width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  const sidebar = page.locator('#chatgpt-toc-sidebar');
  const title = page.locator('#chatgpt-toc-title');
  const top = () => sidebar.evaluate((e) => e.getBoundingClientRect().top);
  const appWidth = await page.locator('#app').evaluate((e) => e.getBoundingClientRect().width);
  const dragTitle = async (delta) => {
    const box = await title.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + delta, { steps: 8 });
    await page.mouse.up();
  };
  expect(await top()).toBe(0);
  await dragTitle(140);
  expect(await top()).toBe(140);
  expect(await sidebar.evaluate((e) => e.getBoundingClientRect().bottom)).toBe(900);
  expect(await page.locator('#app').evaluate((e) => e.getBoundingClientRect().width)).toBe(appWidth);
  await dragTitle(-200);
  expect(await top()).toBe(0);
  await dragTitle(1500);
  expect(await top()).toBe(780);
  await title.dblclick();
  expect(await top()).toBe(0);
  await title.press('ArrowDown');
  expect(await top()).toBe(10);
  await title.press('Home');
  expect(await top()).toBe(0);
  const box = await title.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 110, { steps: 5 });
  await title.press('Escape');
  await page.mouse.up();
  expect(await top()).toBe(0);
  await dragTitle(100);
  await page.setViewportSize({ width: 1280, height: 180 });
  await expect.poll(top).toBe(60);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => { history.pushState({}, '', '/different-page'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await expect.poll(top).toBe(0);
  await page.locator('.toc-pin').click();
  await page.mouse.move(100, 400);
  await expect(page.locator('#chatgpt-toc-sidebar')).toHaveAttribute('aria-hidden', 'true');
  await page.mouse.move(1279, 400);
  await page.locator('.toc-pin').click();
  expect(await top()).toBe(0);
  await dragTitle(100);
  await page.goto('https://chatgpt.com/c/fixture');
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  expect(await top()).toBe(0);
});

test('reverse-scroll TOC navigation stays at the selected heading and survives an absent thread', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);

  await page.evaluate(() => {
    document.getElementById('thread').hidden = true;
    const thread = document.querySelector('[data-chatgpt-conversation-selection-target]');
    thread.hidden = false;
    const scroller = thread.querySelector('[data-app-action-timeline-scroll]');
    scroller.style.cssText = 'height:600px;overflow-y:auto;display:flex;flex-direction:column-reverse';
    const content = thread.querySelector('[data-thread-user-message-navigation-content]');
    content.style.flexShrink = '0';
    const assistant = thread.querySelector('[data-markdown-text-style="assistant-message"]');
    assistant.replaceChildren();
    for (const label of ['Upper destination', 'Lower destination']) {
      const heading = document.createElement('h2');
      heading.textContent = label;
      const spacer = document.createElement('p');
      spacer.style.height = '1400px';
      spacer.textContent = 'Conversation content';
      assistant.append(heading, spacer);
    }
    scroller.scrollTop = 0;
  });

  for (const label of ['Upper destination', 'Lower destination', 'Upper destination']) {
    await page.evaluate(() => {
      const scroller = document.querySelector('[data-app-action-timeline-scroll]');
      globalThis.__motionSamples = [scroller.scrollTop];
      const capture = () => {
        globalThis.__motionSamples.push(scroller.scrollTop);
        globalThis.__motionFrame = requestAnimationFrame(capture);
      };
      globalThis.__motionFrame = requestAnimationFrame(capture);
    });
    await page.locator('.toc-item').filter({ hasText: label }).click();
    const alignment = () => page.evaluate((text) => {
      const scroller = document.querySelector('[data-app-action-timeline-scroll]');
      const heading = [...document.querySelectorAll('[data-markdown-text-style] h2')]
        .find((element) => element.textContent === text);
      return {
        scrollTop: scroller.scrollTop,
        delta: heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top
          - TOCNavigator.getNavigationOffset(innerHeight)
      };
    }, label);
    await expect.poll(async () => Math.abs((await alignment()).delta)).toBeLessThanOrEqual(2);
    const position = (await alignment()).scrollTop;
    const samples = await page.evaluate(() => {
      cancelAnimationFrame(globalThis.__motionFrame);
      return globalThis.__motionSamples;
    });
    const start = samples[0];
    expect(samples.some((top) => top > Math.min(start, position) + 2 && top < Math.max(start, position) - 2), JSON.stringify(samples)).toBe(true);
    expect(position).toBeLessThan(0);
    await page.waitForTimeout(1000);
    expect(Math.abs((await alignment()).scrollTop - position)).toBeLessThanOrEqual(2);
  }

  // A newer click must replace both the old animation and its delayed correction.
  await page.evaluate(async () => {
    document.querySelectorAll('.toc-item')[1].click();
    await new Promise(requestAnimationFrame);
    document.querySelectorAll('.toc-item')[0].click();
  });
  await expect.poll(() => page.evaluate(() => {
    const scroller = document.querySelector('[data-app-action-timeline-scroll]');
    const heading = document.querySelector('[data-markdown-text-style] h2');
    return Math.abs(heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight));
  })).toBeLessThanOrEqual(2);
  await page.waitForTimeout(400);
  const interruptedPosition = await page.evaluate(async () => {
    document.querySelectorAll('.toc-item')[1].click();
    await new Promise(requestAnimationFrame);
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true }));
    const scroller = document.querySelector('[data-app-action-timeline-scroll]');
    scroller.scrollTo({ top: -500, behavior: 'auto' });
    return scroller.scrollTop;
  });
  await page.waitForTimeout(400);
  expect(await page.locator('[data-app-action-timeline-scroll]').evaluate((e) => e.scrollTop)).toBeCloseTo(interruptedPosition, 0);

  const retainedGroups = await page.locator('.toc-group').count();
  await page.evaluate(() => {
    document.querySelector('[data-chatgpt-conversation-selection-target]').remove();
    document.getElementById('thread').remove();
    window.dispatchEvent(new Event('scroll'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(retainedGroups);
  await expect(page.locator('#chatgpt-toc-sidebar')).not.toHaveAttribute('hidden');
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  await page.waitForTimeout(100);
  expect(pageErrors).toEqual([]);
});

for (const preference of [true, false]) {
  test(`page transitions and overlays preserve the manual ${preference ? 'open' : 'closed'} state`, async ({ page }) => {
    await page.addInitScript(() => {
      globalThis.__tocWrites = [];
      globalThis.chrome = { storage: { local: {
        get: async () => ({ sidebarVisible: true }),
        set: async (value) => globalThis.__tocWrites.push(value)
      } } };
    });
    await openConversationFixture(page);
    await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
    if (!preference) await page.locator('.toc-pin').click();
    await page.evaluate(() => { globalThis.__tocWrites = []; });
    const assertState = async () => {
      await expect.poll(() => page.evaluate(() => ({
        sidebarHidden: document.querySelector('#chatgpt-toc-sidebar').hidden,
        pinned: document.querySelector('.toc-pin').getAttribute('aria-pressed') === 'true',
        reserve: document.body.classList.contains('chatgpt-toc-open'),
        appWidth: document.querySelector('.chatgpt-toc-app-root').getBoundingClientRect().width
      }))).toEqual({ sidebarHidden: false, pinned: preference, reserve: preference, appWidth: await page.evaluate((open) => innerWidth - (open ? 200 : 0), preference) });
    };
    await assertState();
    const rootMarkerWrites = await page.evaluate(async () => {
      let writes = 0;
      const observer = new MutationObserver((records) => { writes += records.length; });
      observer.observe(document.querySelector('.chatgpt-toc-app-root'), { attributes: true, attributeFilter: ['class'] });
      for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
      observer.disconnect();
      return writes;
    });
    expect(rootMarkerWrites).toBe(0);
    for (const pathname of ['/settings/general-settings', '/g/g-p-project/project', '/workspace/agents/task', '/']) {
      await page.evaluate((url) => { document.getElementById('thread').hidden = url !== '/settings/general-settings'; history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')); }, pathname);
      await assertState();
      if (pathname !== '/settings/general-settings') {
        await expect(page.locator('#chatgpt-toc-sidebar .toc-status')).toHaveText('No table of contents items');
        await expect(page.locator('.toc-group')).toHaveCount(0);
      }
      await page.evaluate(() => { document.getElementById('thread').hidden = false; history.pushState({}, '', '/g/g-p-project/c/fixture'); window.dispatchEvent(new PopStateEvent('popstate')); });
      await assertState();
    }
    await page.evaluate(() => { history.pushState({}, '', '/new/unknown/conversation-route'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await assertState();
    const overlayWidth = await page.locator('.chatgpt-toc-app-root').evaluate((e) => e.getBoundingClientRect().width);
    await page.evaluate(() => {
      const dialog = document.createElement('div');
      dialog.id = 'modal-probe'; dialog.setAttribute('role', 'dialog');
      dialog.style.cssText = 'position:fixed;inset:0;background:white';
      document.body.append(dialog);
    });
    await assertState();
    expect(await page.locator('.chatgpt-toc-app-root').evaluate((e) => e.getBoundingClientRect().width)).toBe(overlayWidth);
    // Hover controls may repeatedly reveal a non-modal quick-chat panel.
    await page.evaluate(async () => {
      const dialog = document.getElementById('modal-probe');
      dialog.setAttribute('aria-modal', 'false');
      globalThis.__overlayStates = [];
      for (let frame = 0; frame < 12; frame++) {
        dialog.hidden = frame % 2 === 0;
        await new Promise(requestAnimationFrame);
        globalThis.__overlayStates.push(document.body.className);
      }
    });
    expect(await page.evaluate(() => new Set(globalThis.__overlayStates).size)).toBe(1);
    await page.evaluate(() => { document.getElementById('modal-probe').hidden = true; });
    await assertState();
    // Zero prompts and a temporary root replacement are still a supported conversation.
    await page.evaluate(() => { document.getElementById('thread').replaceChildren(); });
    await assertState();
    await page.evaluate(() => { document.getElementById('thread').remove(); });
    await assertState();
    expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual([]);
    // Manual close/open remains available even after navigating to a page with no source.
    await page.evaluate(() => { history.pushState({}, '', '/unsupported'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await assertState();
    if (!preference) {
      await page.mouse.move(100, 400);
      await page.mouse.move(1279, 400);
      await expect(page.locator('#chatgpt-toc-sidebar')).toHaveAttribute('aria-hidden', 'false');
    }
    await page.locator('.toc-pin').click();
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('chatgpt-toc-open'))).toBe(!preference);
    expect(await page.evaluate(() => globalThis.__tocWrites)).toEqual([{ sidebarVisible: !preference }]);
  });
}

test('attachment-only prompts pair with long responses and retain their headings', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const thread = document.getElementById('thread');
    thread.setAttribute('data-app-action-timeline-scroll', '');
    thread.style.cssText = 'height:500px;overflow-y:auto';
    thread.innerHTML = '<div data-turn-key="attachment-turn"><div class="group/user-message" data-chatgpt-search-unit-key="attachment:user" data-chatgpt-search-message-ids="attachment"><button aria-label="anonymous.txt">anonymous.txt</button></div><div data-chatgpt-search-unit-key="attachment:assistant"><h4 data-conversation-role="assistant">Assistant</h4><div data-markdown-text-style="assistant-message"><h1>Meeting notes</h1><p>' + 'Long response. '.repeat(1500) + '</p><h2>Decisions</h2><p style="height:1000px">End</p></div></div></div>';
    history.pushState({}, '', '/g/project/c/attachment-only');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-item')).toHaveCount(2);
  await expect(page.locator('.toc-item').first()).toContainText('Meeting notes');
  await page.locator('.toc-item').filter({ hasText: 'Decisions' }).click();
  await expect.poll(() => page.locator('#thread h2').evaluate((e) => Math.abs(e.getBoundingClientRect().top - document.getElementById('thread').getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight)))).toBeLessThanOrEqual(2);
});

test('conversation-start button appears only while earlier turns are virtualized', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').hidden = true;
    const thread = document.querySelector('[data-chatgpt-conversation-selection-target]');
    thread.hidden = false;
    const scroller = thread.querySelector('[data-app-action-timeline-scroll]');
    scroller.style.cssText = 'height:500px;overflow-y:auto';
    const content = thread.querySelector('[data-thread-user-message-navigation-content]');
    const turn = content.querySelector('[data-turn-key]');
    const list = document.createElement('div');
    list.className = 'relative shrink-0';
    list.style.height = '3000px';
    const offset = document.createElement('div');
    offset.id = 'virtual-turn-offset';
    offset.style.marginTop = '0px';
    offset.append(turn);
    list.append(offset);
    content.append(list);
    scroller.scrollTop = 500;
  });
  await expect(page.locator('.toc-item')).toHaveCount(1);
  await expect(page.locator('.toc-load-earlier')).toHaveCount(0);
  await page.evaluate(() => { document.getElementById('virtual-turn-offset').style.marginTop = '1000px'; });
  await expect(page.locator('.toc-load-earlier')).toHaveCount(1);
  await page.locator('.toc-load-earlier').click();
  await expect.poll(() => page.locator('[data-app-action-timeline-scroll]').evaluate((e) => e.scrollTop)).toBe(0);
  // The button remains while the leading turns have not actually reappeared.
  await expect(page.locator('.toc-load-earlier')).toHaveCount(1);
  await page.evaluate(() => { document.getElementById('virtual-turn-offset').style.marginTop = '0px'; });
  await expect(page.locator('.toc-load-earlier')).toHaveCount(0);
  // Fully rendered documents and feeds never need this conversation control.
  await page.evaluate(() => {
    document.querySelector('[data-chatgpt-conversation-selection-target]').hidden = true;
    const root = document.createElement('div');
    root.setAttribute('data-markdown-copy-content', '');
    root.innerHTML = '<div class="ProseMirror"><h1>Document</h1><p style="height:2000px">Body</p></div>';
    document.querySelector('main').append(root);
    history.pushState({}, '', '/document-probe');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-item')).toHaveCount(1);
  await expect(page.locator('.toc-load-earlier')).toHaveCount(0);
});

test('writing editors and missing TOC sources keep conversation width adjustments active', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.querySelector('main').style.cssText = 'max-width:none;padding:0';
    const wrapper = document.createElement('div');
    wrapper.id = 'wide-response-probe';
    wrapper.className = 'max-w-app-content';
    wrapper.setAttribute('data-thread-user-message-navigation-content', 'true');
    wrapper.style.cssText = 'width:100%;max-width:672px;margin:auto';
    wrapper.innerHTML = '<div data-markdown-text-style="assistant-message">Response</div><form data-chatgpt-composer data-composer-placement="thread"></form>';
    document.getElementById('thread').append(wrapper);
  });
  const widths = () => page.evaluate(() => ['#wide-response-probe', '#wide-response-probe form']
    .map((selector) => Math.round(document.querySelector(selector).getBoundingClientRect().width)));
  await expect.poll(widths).toEqual([1000, 1000]);
  await page.evaluate(() => {
    const editor = document.createElement('section');
    editor.id = 'writing-editor-probe';
    editor.style.cssText = 'width:320px;max-width:320px';
    editor.innerHTML = '<div data-markdown-copy-content><div class="ProseMirror" contenteditable="true"><h1>Writing editor</h1></div></div>';
    document.getElementById('thread').append(editor);
  });
  // An embedded editor must not replace the conversation as the TOC source.
  await expect(page.locator('.toc-group-title').first()).toHaveText('Prompt 1');
  await expect.poll(widths).toEqual([1000, 1000]);
  expect(await page.locator('#writing-editor-probe').evaluate((e) => e.getBoundingClientRect().width)).toBe(320);
  await page.locator('.toc-pin').click();
  await expect.poll(widths).toEqual([1000, 1000]);
  await page.evaluate(() => {
    document.getElementById('thread').hidden = true;
    history.pushState({}, '', '/empty');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(0);
  await expect(page.locator('body')).toHaveClass(/\bchatgpt-toc-wide\b/);
  await page.evaluate(() => {
    document.getElementById('writing-editor-probe').remove();
    document.getElementById('thread').hidden = false;
  });
  await expect.poll(widths).toEqual([1000, 1000]);
});

test('initial composer widens independently of TOC and survives first-message rendering', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').hidden = true;
    const main = document.createElement('main');
    main.id = 'initial-composer-probe';
    main.style.cssText = 'width:100%;max-width:none;padding:0';
    main.innerHTML = '<div id="native-composer-cap" style="box-sizing:border-box;max-width:672px;width:100%;padding:20px;margin:auto"><div style="display:contents"><form data-chatgpt-composer data-composer-placement="home" style="height:50px"></form></div></div>';
    document.getElementById('app').append(main);
    history.pushState({}, '', '/project/initial');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const width = () => page.locator('#initial-composer-probe form').evaluate((e) => e.getBoundingClientRect().width);
  await expect.poll(width).toBe(960);
  await expect(page.locator('#chatgpt-toc-sidebar')).not.toHaveAttribute('hidden');
  await expect(page.locator('#chatgpt-toc-toggle')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains('chatgpt-toc-open'))).toBe(true);
  await page.evaluate(() => { document.getElementById('native-composer-cap').className = ''; });
  await expect.poll(width).toBe(960);
  await page.evaluate(() => {
    const dialog = document.createElement('div'); dialog.id = 'initial-modal';
    dialog.setAttribute('role', 'dialog'); dialog.style.cssText = 'position:fixed;inset:0'; document.body.append(dialog);
  });
  await expect.poll(width).toBe(960);
  await page.evaluate(() => { document.getElementById('initial-modal').remove(); });
  await expect.poll(width).toBe(960);
  // Simulate the DOM transition after the first message without posting anything.
  await page.evaluate(() => {
    document.getElementById('initial-composer-probe').remove();
    document.getElementById('thread').hidden = false;
    const form = document.createElement('form'); form.id = 'first-message-composer';
    form.setAttribute('data-chatgpt-composer', ''); form.setAttribute('data-composer-placement', 'thread');
    document.getElementById('thread').append(form);
    history.pushState({}, '', '/g/project/c/first-message'); window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#chatgpt-toc-sidebar')).not.toHaveAttribute('hidden');
  expect(await page.evaluate(() => document.body.classList.contains('chatgpt-toc-wide'))).toBe(true);
  await expect(page.locator('#first-message-composer')).toHaveAttribute('data-chatgpt-toc-composer-width', '');
});

test('shared composer markers widen Work and unfamiliar placements through nested caps', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').hidden = true;
    const main = document.createElement('main');
    main.id = 'shared-composer-pane';
    main.style.cssText = 'width:100%;max-width:none;padding:0';
    main.innerHTML = `<div id="outer-cap" style="width:100%;max-width:720px;padding:20px;box-sizing:border-box;margin:auto">
      <div id="inner-cap" style="width:100%;max-width:672px;padding:20px;box-sizing:border-box;margin:auto">
        <form id="shared-composer" data-chatgpt-composer data-composer-placement="home" style="height:50px"></form>
      </div></div><textarea id="unrelated-setting" style="box-sizing:border-box;width:300px;max-width:300px"></textarea>
      <nav><form data-thread-find-composer style="width:150px;height:30px"></form></nav>`;
    document.getElementById('app').append(main);
  });
  const composer = page.locator('#shared-composer');
  const width = () => composer.evaluate((e) => e.getBoundingClientRect().width);
  await expect.poll(width).toBe(920);
  // Match Work's real DOM: only the shared marker remains. Attribute-only
  // transitions must be detected without relying on a class or route change.
  await composer.evaluate((e) => {
    e.setAttribute('data-thread-find-composer', 'true');
    e.removeAttribute('data-chatgpt-composer');
  });
  await expect.poll(width).toBe(920);
  await composer.evaluate((e) => { e.setAttribute('data-composer-placement', 'agent-configuration'); });
  await expect.poll(width).toBe(920);
  await composer.evaluate((e) => { e.removeAttribute('data-composer-placement'); });
  await expect.poll(width).toBe(920);
  expect(await page.locator('#unrelated-setting').evaluate((e) => e.getBoundingClientRect().width)).toBe(300);
  await expect(page.locator('#shared-composer-pane nav [data-chatgpt-toc-composer-width]')).toHaveCount(0);
  await expect(page.locator('#shared-composer-pane')).not.toHaveAttribute('data-chatgpt-toc-composer-width');
  // Removing the last semantic marker restores the native caps.
  await composer.evaluate((e) => { e.removeAttribute('data-thread-find-composer'); });
  await expect(page.locator('#shared-composer-pane [data-chatgpt-toc-composer-width]')).toHaveCount(0);
  await expect.poll(width).toBe(632);
  await composer.evaluate((e) => { e.setAttribute('data-thread-find-composer', 'true'); });
  await expect.poll(width).toBe(920);
  await page.locator('#shared-composer-pane').evaluate((e) => { e.hidden = true; });
  await expect(page.locator('#shared-composer-pane [data-chatgpt-toc-composer-width]')).toHaveCount(0);
});

test('multiple composer panes lift local caps without changing dialog boundaries', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    for (const [id, width] of [['first-pane', 420], ['second-pane', 500]]) {
      const dialog = document.createElement('div');
      dialog.id = id;
      dialog.setAttribute('role', 'dialog');
      dialog.style.cssText = `position:fixed;top:50px;left:0;width:${width}px;max-width:${width}px`;
      dialog.innerHTML = '<div style="width:100%;max-width:200px"><form data-thread-find-composer style="height:50px"></form></div>';
      document.body.append(dialog);
    }
  });
  for (const [id, width] of [['first-pane', 420], ['second-pane', 500]]) {
    await expect.poll(() => page.locator(`#${id} form`).evaluate((e) => e.getBoundingClientRect().width)).toBe(width);
    expect(await page.locator(`#${id}`).evaluate((e) => e.getBoundingClientRect().width)).toBe(width);
    await expect(page.locator(`#${id}`)).not.toHaveAttribute('data-chatgpt-toc-composer-width');
  }
  await page.locator('#first-pane').evaluate((e) => { e.remove(); });
  await expect.poll(() => page.locator('#second-pane form').evaluate((e) => e.getBoundingClientRect().width)).toBe(500);
});

test('project menus, tooltips and settings keep the width of the composer and chat list behind them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <main style="position:fixed;z-index:70;top:220px;left:100px;width:900px;max-width:none;padding:0">
        <div id="project-menu-width-probe" style="width:100%;max-width:600px;margin:auto">
          <form data-chatgpt-composer style="display:flex;width:100%">
            <div contenteditable="true" style="flex:1;min-height:40px"></div>
            <button type="button">Voice</button>
          </form>
          <div id="project-chat-list-probe">Project chats</div>
        </div>
      </main>
    `);
  });
  const layout = page.locator('#project-menu-width-probe');
  const widths = () => layout.evaluate((e) =>
    [...e.children].map((element) => element.getBoundingClientRect().width));
  await expect.poll(widths).toEqual([900, 900]);
  for (const popup of [{ role: 'menu' }, { role: 'tooltip' }, { role: 'tooltip', nested: true }]) {
    const covered = await layout.locator('button').evaluate(async (button, { role, nested }) => {
      const box = button.getBoundingClientRect();
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-radix-popper-content-wrapper', '');
      wrapper.style.cssText = `position:fixed;z-index:90;left:${box.left - 20}px;top:${box.top - 20}px;width:160px;height:100px`;
      wrapper.innerHTML = `<div role="${role}" style="width:100%;height:100%;background:white"><span>Project settings</span></div>`;
      (nested ? button.form : document.body).append(wrapper);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return wrapper.contains(hit);
    }, popup);
    expect(covered).toBe(true);
    expect(await widths()).toEqual([900, 900]);
    await page.locator('[data-radix-popper-content-wrapper]').evaluate((element) => element.remove());
    await expect.poll(widths).toEqual([900, 900]);
  }

  await page.evaluate(async () => {
    document.body.style.pointerEvents = 'none';
    document.body.insertAdjacentHTML('beforeend', `
      <section id="project-settings-probe" role="dialog" aria-modal="true"
          style="position:fixed;z-index:90;left:400px;top:200px;width:512px;height:300px;pointer-events:auto;background:white">
        <textarea aria-label="Instructions" style="width:480px;box-sizing:border-box"></textarea>
      </section>
    `);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await widths()).toEqual([900, 900]);
  await expect(layout.locator('button')).toHaveCSS('pointer-events', 'none');
  const dialog = page.locator('#project-settings-probe');
  const instructions = dialog.getByRole('textbox', { name: 'Instructions' });
  await expect(dialog).toHaveCSS('width', '512px');
  await expect(instructions).toHaveCSS('width', '480px');
  await instructions.click();
  await expect(instructions).toBeFocused();
  await dialog.evaluate((element) => {
    element.remove();
    document.body.style.pointerEvents = '';
  });
  await expect.poll(widths).toEqual([900, 900]);
  await expect(layout.locator('button')).toHaveCSS('pointer-events', 'auto');
});

for (const native of [true, false]) {
  test(`${native ? 'Native' : 'ARIA'} modal keeps validated composer width within the available pane`, async ({ page }) => {
    await page.setViewportSize({ width: 1645, height: 900 });
    await openConversationFixture(page);
    await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', `
        <main id="modal-width-pane" style="position:fixed;z-index:70;top:220px;left:100px;width:calc(100vw - 320px);max-width:none;padding:0">
          <div id="modal-width-cap" style="width:100%;max-width:640px;margin:auto">
            <form data-chatgpt-composer style="display:flex;width:100%">
              <textarea aria-label="Chat input" style="flex:1;min-height:40px"></textarea>
              <button type="button">Voice</button>
            </form>
          </div>
          <aside hidden style="position:absolute;inset:0 0 0 auto;width:150px;background:white"></aside>
        </main>
      `);
    });
    const pane = page.locator('#modal-width-pane');
    const composer = pane.locator('form');
    const marker = 'data-chatgpt-toc-composer-width';
    const width = () => composer.evaluate((element) => Math.round(element.getBoundingClientRect().width));
    const settleLayout = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect.poll(width).toBe(1316);

    await page.evaluate((native) => {
      const modal = document.createElement(native ? 'dialog' : 'section');
      modal.id = 'composer-modal';
      modal.innerHTML = '<button>Dismiss dialog</button>';
      const pane = document.getElementById('modal-width-pane');
      if (native) {
        document.body.append(modal);
        modal.showModal();
      } else {
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.cssText = 'position:fixed;z-index:90;inset:0;background:#fff8';
        document.body.append(modal);
        pane.inert = true;
        pane.setAttribute('aria-hidden', 'true');
        modal.querySelector('button').focus();
      }
    }, native);
    await settleLayout();
    expect(await width()).toBe(1316);
    await expect(page.getByRole('button', { name: 'Dismiss dialog' })).toBeFocused();
    expect(await composer.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('#composer-modal');
    })).toBe(true);

    await pane.locator('aside').evaluate((panel) => { panel.hidden = false; });
    await expect.poll(width).toBe(1025);
    await expect(composer).toHaveAttribute(marker, '1025');
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(width).toBe(660);
    await expect(composer).toHaveAttribute(marker, '660');
    await pane.locator('aside').evaluate((panel) => { panel.hidden = true; });
    await expect.poll(width).toBe(960);

    // A different route or composer cannot reuse the old wrapper override.
    if (native) {
      await composer.evaluate((element) => {
        const replacement = document.createElement('form');
        replacement.setAttribute('data-chatgpt-composer', '');
        replacement.style.cssText = 'display:flex;width:100%';
        replacement.append(...element.childNodes);
        element.replaceWith(replacement);
      });
    } else {
      await page.evaluate(() => history.pushState({}, '', '/c/after-modal-navigation'));
    }
    await expect.poll(width).toBe(640);
    await expect(pane.locator('#modal-width-cap')).not.toHaveAttribute(marker);
    await page.evaluate(() => {
      document.getElementById('composer-modal').remove();
      const pane = document.getElementById('modal-width-pane');
      pane.inert = false;
      pane.removeAttribute('aria-hidden');
    });
    await expect.poll(width).toBe(960);
    const input = pane.getByRole('textbox', { name: 'Chat input' });
    await input.click();
    await expect(input).toBeFocused();
    await pane.getByRole('button', { name: 'Voice' }).click({ trial: true });
  });
}

test('draft attachments and hover controls do not toggle the composer width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  const marker = 'data-chatgpt-toc-composer-width';
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <style>
        #width-attachment { position: relative; width: 122px; height: 84px; background: #ddd; }
        #width-attachment button { position: absolute; top: 0; right: 0; opacity: 0; pointer-events: none; }
        #width-attachment:hover button, #width-attachment:focus-within button { opacity: 1; pointer-events: auto; }
        #attachment-width-hint { position: absolute; z-index: 1; left: 0; top: 84px; width: 24px; height: 30px; }
      </style>
      <main id="attachment-width-pane" style="position:fixed;z-index:70;top:220px;left:100px;width:900px;max-width:none;padding:0">
        <div style="width:100%;max-width:600px;margin:auto">
          <form data-chatgpt-composer style="position:relative;width:100%">
            <textarea aria-label="Message" style="display:block;box-sizing:border-box;width:100%;height:40px"></textarea>
            <button type="button">Send</button>
          </form>
        </div>
      </main>
    `);
  });
  const composer = page.locator('#attachment-width-pane form');
  const attachment = page.locator('#width-attachment');
  const width = () => composer.evaluate((element) => Math.round(element.getBoundingClientRect().width));
  await expect.poll(width).toBe(900);
  await composer.evaluate((form) => {
    form.insertAdjacentHTML('afterbegin', '<div id="width-attachment">mock.txt <button type="button" aria-label="Remove attachment">×</button></div>');
    const card = form.querySelector('#width-attachment');
    const tooltip = document.createElement('div');
    tooltip.setAttribute('role', 'tooltip');
    tooltip.style.cssText = 'position:fixed;z-index:90;top:180px;left:250px';
    tooltip.textContent = 'mock.txt';
    const hint = document.createElement('span');
    hint.id = 'attachment-width-hint';
    const removeHoverElements = () => {
      tooltip.remove();
      hint.remove();
    };
    card.addEventListener('pointerenter', () => {
      document.body.append(tooltip);
      if (card.hasAttribute('data-show-hint')) form.append(hint);
    });
    card.addEventListener('pointerleave', removeHoverElements);
    card.querySelector('button').addEventListener('click', () => {
      removeHoverElements();
      card.remove();
    });
  });
  const remove = attachment.getByRole('button', { name: 'Remove attachment' });
  await expect(remove).toHaveCSS('pointer-events', 'none');
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect.soft(await width(), 'attaching a file preserves the expanded width').toBe(900);
  expect.soft(await composer.getAttribute(marker)).toBe('');

  await composer.evaluate((form, attribute) => {
    const changes = [];
    const observer = new MutationObserver((records) => {
      changes.push(...records.map((record) => record.oldValue));
    });
    observer.observe(form, { attributes: true, attributeFilter: [attribute], attributeOldValue: true });
    form.readWidthChanges = () => {
      observer.disconnect();
      return changes;
    };
  }, marker);
  // This point is over the card at native width and outside it at expanded width.
  // Keeping the pointer here catches layout changes that repeatedly flip hover state.
  await page.mouse.move(280, 250);
  const samples = await composer.evaluate(async (form) => {
    const widths = new Set();
    for (let frame = 0; frame < 30; frame += 1) {
      await new Promise(requestAnimationFrame);
      widths.add(Math.round(form.getBoundingClientRect().width));
    }
    return { widths: [...widths], changes: form.readWidthChanges() };
  });
  expect.soft(samples).toEqual({ widths: [900], changes: [] });

  await attachment.evaluate((card) => card.setAttribute('data-show-hint', ''));
  await attachment.hover();
  await expect(remove).toHaveCSS('pointer-events', 'auto');
  expect(await composer.getByRole('textbox').evaluate((input) => {
    const box = input.getBoundingClientRect();
    return document.elementFromPoint(box.left + 8, box.top + box.height / 2)?.id;
  })).toBe('attachment-width-hint');
  await expect.poll(width).toBe(900);
  await remove.click();
  await expect(attachment).toHaveCount(0);
  await expect.poll(width).toBe(900);
});

test('the TOC hover preview overlays the composer without shrinking it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  const sidebar = page.locator('#chatgpt-toc-sidebar');
  await page.getByRole('button', { name: 'Unpin table of contents' }).click();
  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await page.evaluate(() => {
    const app = document.getElementById('app');
    app.style.position = 'relative';
    app.insertAdjacentHTML('beforeend', `
      <main id="hover-composer-pane" style="position:absolute;inset:220px 0 auto 240px;max-width:none;padding:0">
        <div style="width:100%;max-width:600px;margin:auto">
          <form data-chatgpt-composer style="width:100%">
            <textarea aria-label="Chat input" style="display:block;box-sizing:border-box;width:100%;height:56px"></textarea>
          </form>
        </div>
      </main>
    `);
    const editor = document.querySelector('#hover-composer-pane textarea');
    editor.addEventListener('input', () => { editor.style.height = '80px'; });
  });
  const composer = page.locator('#hover-composer-pane form');
  const editor = composer.getByRole('textbox');
  const width = () => composer.evaluate((element) => element.getBoundingClientRect().width);
  const sidebarLeft = () => sidebar.evaluate((element) => Math.round(element.getBoundingClientRect().left));
  await expect.poll(width).toBe(1000);
  await editor.click({ position: { x: 12, y: 16 } });
  await page.mouse.move(1279, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'false');
  await expect.poll(sidebarLeft).toBe(1080);
  await page.keyboard.type('Keep typing');
  await expect(editor).toHaveCSS('height', '80px');
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await width()).toBe(1000);
  const box = await composer.boundingBox();
  expect(box.x + box.width).toBeGreaterThan(await sidebarLeft());

  await page.mouse.move(100, 400);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await expect.poll(sidebarLeft).toBe(1280);
  expect(await width()).toBe(1000);

  await page.mouse.move(1279, 400);
  await page.getByRole('button', { name: 'Pin table of contents' }).click();
  await expect.poll(width).toBe(840);
  await editor.click({ position: { x: 12, y: 16 } });
  await expect(editor).toBeFocused();
});

test('a long draft keeps its width while the editor is clipped and scrolled', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <main id="long-draft-pane" style="position:fixed;z-index:70;top:180px;left:100px;width:900px;max-width:none;padding:0">
        <div style="width:100%;max-width:600px;margin:auto">
          <form data-chatgpt-composer style="width:100%">
            <div style="max-height:160px;overflow-y:auto">
              <div data-composer-markdown contenteditable="true" role="textbox" aria-label="Message"
                  style="min-height:40px;line-height:24px;white-space:pre-wrap;overflow-wrap:anywhere"></div>
            </div>
            <button type="button">Send</button>
          </form>
        </div>
      </main>
    `);
  });
  const form = page.locator('#long-draft-pane form');
  const editor = form.getByRole('textbox');
  const marker = 'data-chatgpt-toc-composer-width';
  await expect(form).toHaveAttribute(marker, '');
  const widths = await form.evaluate(async (form, marker) => {
    const editor = form.querySelector('[data-composer-markdown]');
    const scroller = editor.parentElement;
    const changes = [];
    const observer = new MutationObserver((records) => changes.push(...records.map((record) => record.oldValue)));
    observer.observe(form, { attributes: true, attributeFilter: [marker], attributeOldValue: true });
    const link = document.createElement('a');
    link.href = 'https://example.com/project';
    link.textContent = 'project';
    editor.replaceChildren('\n\naslack\n\n> ' + 'a'.repeat(600), link,
      'a'.repeat(1000) + '\n\n' + '> adsf\n>\n'.repeat(18) + '\nadsf\n\n'.repeat(8) + '\n'.repeat(12));
    const samples = [];
    for (const scrollTop of [0, scroller.scrollHeight, 0]) {
      scroller.scrollTop = scrollTop;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      samples.push(form.getBoundingClientRect().width);
    }
    observer.disconnect();
    const editorBox = editor.getBoundingClientRect();
    const scrollerBox = scroller.getBoundingClientRect();
    return { clippedAtCenter: editorBox.top + editorBox.height / 2 > scrollerBox.bottom, changes, samples };
  }, marker);
  expect(widths).toEqual({ clippedAtCenter: true, changes: [], samples: [900, 900, 900] });
  await editor.click({ position: { x: 24, y: 16 } });
  await expect(editor).toBeFocused();
  await form.getByRole('button', { name: 'Send' }).click({ trial: true });
});

test('composer stays reachable when a panel opens and its wrapper moves without resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1645, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const app = document.getElementById('app');
    app.style.position = 'relative';
    const style = document.createElement('style');
    style.textContent = '#guard-shift.shifted { transform: translateX(-140px) }';
    app.append(style);
    const layout = document.createElement('div');
    layout.innerHTML = `
      <aside style="position:absolute;inset:0 auto 0 0;width:290px;z-index:1;background:#ccc"></aside>
      <main id="guard-pane" style="position:absolute;inset:0 0 0 290px;max-width:none;padding:0">
        <div id="guard-shift" style="position:absolute;inset:auto 0 30px;transition:transform 120ms">
          <div id="guard-backdrop" style="box-sizing:border-box;width:100%;max-width:808px;margin:auto;padding:20px">
            <form data-chatgpt-composer style="box-sizing:border-box;width:100%;display:flex;gap:8px">
              <div contenteditable="true" style="flex:1;min-height:36px"></div>
              <button type="submit">Send</button>
            </form>
          </div>
        </div>
        <aside id="guard-right" hidden style="position:absolute;inset:0 0 0 auto;width:80px;z-index:1;background:#ccc"></aside>
      </main>`;
    app.append(layout);
  });
  const pane = page.locator('#guard-pane');
  const composer = pane.locator('form');
  const shift = pane.locator('#guard-shift');
  const right = pane.locator('#guard-right');
  const marker = 'data-chatgpt-toc-composer-width';
  const checkGeometry = () => composer.evaluate((form) => {
    const backdrop = form.parentElement.getBoundingClientRect();
    const pane = form.closest('main');
    const span = pane.getBoundingClientRect();
    const panel = pane.querySelector('aside');
    const right = panel.hidden ? span.right : panel.getBoundingClientRect().left;
    return backdrop.left >= span.left - 1 && backdrop.right <= right + 1;
  });
  const checkControls = async () => {
    expect(await checkGeometry()).toBe(true);
    await composer.locator('[contenteditable]').click({ position: { x: 8, y: 16 } });
    await expect(composer.locator('[contenteditable]')).toBeFocused();
    await composer.getByRole('button', { name: 'Send' }).click({ trial: true });
  };
  await expect(composer).toHaveAttribute(marker, '');
  const wide = await composer.boundingBox();
  const shiftBefore = await shift.boundingBox();
  await checkControls();

  await right.evaluate((panel) => { panel.hidden = false; });
  await expect(composer).toHaveAttribute(marker, /^\d+$/);
  expect((await composer.boundingBox()).width).toBeLessThan(wide.width);
  await checkControls();
  await right.evaluate((panel) => { panel.hidden = true; });
  await expect(composer).toHaveAttribute(marker, '');

  await shift.evaluate((wrapper) => { wrapper.classList.add('shifted'); });
  await expect.poll(async () => Math.round((await shift.boundingBox()).x)).toBe(Math.round(shiftBefore.x - 140));
  // Compositor transforms can introduce floating-point noise in the bounding box.
  expect((await shift.boundingBox()).width).toBeCloseTo(shiftBefore.width, 3);
  await expect(composer).toHaveAttribute(marker, /^\d+$/);
  expect((await composer.boundingBox()).width).toBeGreaterThan(768);
  await checkControls();

  await shift.evaluate((wrapper) => { wrapper.classList.remove('shifted'); });
  await expect.poll(async () => Math.round((await shift.boundingBox()).x)).toBe(Math.round(shiftBefore.x));
  await expect(composer).toHaveAttribute(marker, '');
  expect((await composer.boundingBox()).width).toBe(wide.width);
});

test('composer restores its native width when its pane or control hit targets are uncertain', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  const groups = page.locator('.toc-group');
  const groupCount = await groups.count();
  await page.evaluate(() => {
    const root = document.createElement('div');
    root.id = 'guard-native';
    root.style.cssText = 'max-width:460px;width:100%;margin:auto';
    root.innerHTML = '<form data-thread-find-composer style="width:100%;height:56px"><textarea style="display:block;width:100%;height:100%;box-sizing:border-box"></textarea></form>';
    document.body.append(root);
  });
  const form = page.locator('#guard-native form');
  const marker = 'data-chatgpt-toc-composer-width';
  await expect(form).not.toHaveAttribute(marker);
  expect((await form.boundingBox()).width).toBe(460);

  await page.evaluate(() => {
    const main = document.querySelector('main');
    main.style.cssText = 'max-width:none;padding:0';
    main.prepend(document.getElementById('guard-native'));
  });
  await expect(form).toHaveAttribute(marker, '');
  const wide = await form.boundingBox();
  expect(wide.width).toBe(1000);
  await page.evaluate(({ x, y, height }) => {
    const overlay = document.createElement('div');
    overlay.id = 'guard-opaque-overlay';
    overlay.style.cssText = `position:fixed;z-index:100;left:${x}px;top:${y}px;height:${height}px;width:40px;background:#ccc`;
    document.body.append(overlay);
  }, wide);
  await expect(form).not.toHaveAttribute(marker);
  expect((await form.boundingBox()).width).toBe(460);
  await form.locator('textarea').click({ position: { x: 8, y: 16 } });
  await expect(form.locator('textarea')).toBeFocused();
  await expect(groups).toHaveCount(groupCount);
  await page.locator('#guard-opaque-overlay').evaluate((overlay) => { overlay.remove(); });
  await expect(form).toHaveAttribute(marker, '');
  expect((await form.boundingBox()).width).toBe(wide.width);

  // The same obstruction at either width is unrelated to widening.
  await page.evaluate(({ x, y, width, height }) => {
    const overlay = document.createElement('div');
    overlay.id = 'guard-unavoidable-overlay';
    overlay.style.cssText = `position:fixed;z-index:100;left:${x}px;top:${y}px;width:${width}px;height:${height}px;background:#ccc`;
    document.body.append(overlay);
  }, wide);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(form).toHaveAttribute(marker, '');
  expect((await form.boundingBox()).width).toBe(wide.width);
});

test('embedded editors retain prompts, expose titles and sections, and track edits and remounts', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').setAttribute('data-app-action-timeline-scroll', '');
    document.getElementById('thread').style.cssText = 'position:fixed;top:40px;left:0;width:800px;height:500px;overflow-y:auto';
    document.getElementById('thread').innerHTML = `
      <article data-turn-key="editor-user-1"><div data-message-author-role="user"><div class="whitespace-pre-wrap">Write two drafts</div></div></article>
      <article data-turn-key="editor-answer-1"><div data-message-author-role="assistant">
        <h2>Ordinary heading</h2><p><strong>Ordinary emphasis</strong></p>
        <section id="draft-card" class="group/writing-block-surface"><textarea aria-label="Subject">Draft subject</textarea>
          <div data-markdown-copy-content><div id="draft-editor" class="ProseMirror" contenteditable="true">
            <p>Opening paragraph</p><p id="section-one"><strong>1. First section</strong></p>
            <p style="height:1400px">Body</p><p id="section-two"><strong>2. Second section</strong></p>
            <p style="height:1400px">End</p><p><strong>Unnumbered emphasis</strong></p>
            <p><strong>3. Partial</strong> paragraph</p><blockquote><p><strong>4. Quoted section</strong></p></blockquote>
          </div></div></section>
        <div data-markdown-copy-content><div class="ProseMirror"><h1>Actual document title</h1><h2>Real section</h2><p><strong>1. Do not infer</strong></p></div></div>
      </div></article>
      <article data-turn-key="editor-user-2"><div data-message-author-role="user"><div class="whitespace-pre-wrap">One more draft</div></div></article>
      <article data-turn-key="editor-answer-2"><div data-message-author-role="assistant">
        <div data-markdown-copy-content><div class="ProseMirror"><p>Opening label</p><p>Plain body</p></div></div>
        <button><div data-markdown-copy-content><div class="ProseMirror"><h1>Preview heading</h1></div></div></button>
        <div data-composer-markdown class="ProseMirror"><h2>Composer heading</h2></div>
      </div></article>`;
    history.pushState({}, '', '/c/editor-fixture');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.toc-group')).toHaveCount(2);
  await expect(page.locator('.toc-group-prompt')).toHaveText(['Write two drafts', 'One more draft']);
  await expect(page.locator('.toc-item .toc-text')).toHaveText([
    'Ordinary heading', 'Draft subject', '1. First section', '2. Second section',
    'Actual document title', 'Real section', 'Opening label'
  ]);
  const titleItem = page.locator('.toc-item').filter({ has: page.locator('.toc-text', { hasText: /^Draft subject$/ }) });
  await titleItem.locator('.toc-collapse-icon').click();
  await expect(page.locator('.toc-item').filter({ hasText: '1. First section' })).toBeHidden();
  await expect(page.locator('.toc-item').filter({ hasText: 'Actual document title' })).toBeVisible();
  await titleItem.locator('.toc-collapse-icon').click();
  for (const id of ['section-two', 'section-one']) {
    const label = await page.locator(`#${id}`).innerText();
    await page.locator('.toc-item').filter({ hasText: label }).click();
    await expect.poll(() => page.locator(`#${id}`).evaluate((e) => Math.abs(e.getBoundingClientRect().top - document.getElementById('thread').getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight)))).toBeLessThanOrEqual(2);
    await expect(page.locator('.toc-item').filter({ hasText: label })).toHaveClass(/active/);
  }
  await page.evaluate(() => {
    const subject = document.querySelector('#draft-card textarea');
    subject.value = 'Updated subject';
    subject.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#section-one strong').textContent = '1. Edited section';
    document.getElementById('section-two').textContent = 'No longer a section';
  });
  await expect(page.locator('.toc-item .toc-text')).toHaveText([
    'Ordinary heading', 'Updated subject', '1. Edited section',
    'Actual document title', 'Real section', 'Opening label'
  ]);
  await page.evaluate(() => {
    const card = document.getElementById('draft-card');
    const replacement = card.cloneNode(true);
    replacement.querySelector('textarea').value = 'Remounted subject';
    replacement.querySelector('#draft-editor').insertAdjacentHTML('beforeend', '<div role="heading" aria-level="2">Semantic heading</div>');
    card.replaceWith(replacement);
  });
  await expect(page.locator('.toc-item .toc-text')).toHaveText([
    'Ordinary heading', 'Remounted subject', 'Semantic heading',
    'Actual document title', 'Real section', 'Opening label'
  ]);
  expect(errors).toEqual([]);
});

test('editor opening labels preserve line breaks and long entries stay within two lines', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    document.getElementById('thread').style.cssText = 'position:fixed;top:40px;left:0;width:800px;height:500px;overflow-y:auto';
    const answer = document.querySelector('[data-message-author-role="assistant"]');
    answer.innerHTML = `<div style="height:800px"></div>
      <div data-markdown-copy-content><div id="opening-editor" class="ProseMirror"><p><br><span> </span><br><span>First <em>formatted</em> line</span><br>Later body must not appear</p><p style="height:800px">Body</p></div></div>
      <h2 id="long-heading">${'Long heading '.repeat(50)}</h2>
      <div style="height:800px"></div>
      <h2 id="same-prefix-heading">${'Long heading '.repeat(50)}different destination</h2>
      <div style="height:800px"></div>`;
  });
  const opening = page.locator('.toc-item').filter({ hasText: /^First formatted line$/ });
  await expect(opening).toHaveCount(1);
  await expect(opening.locator('.toc-text')).toHaveAttribute('title', 'First formatted line');
  const longItem = page.locator('.toc-item').filter({ hasText: /different destination$/ });
  for (const width of [160, 200, 600]) {
    await page.locator('#chatgpt-toc-sidebar').evaluate((sidebar, width) => { sidebar.style.width = `${width}px`; }, width);
    const metrics = await longItem.locator('.toc-text').evaluate((text) => ({
      height: text.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(text).lineHeight),
      contentHeight: text.scrollHeight, title: text.title, label: text.textContent
    }));
    expect(metrics.height).toBeLessThanOrEqual(metrics.lineHeight * 2 + 1);
    expect(metrics.contentHeight).toBeGreaterThan(metrics.height);
    expect(metrics.title).toBe(metrics.label);
  }
  await longItem.click();
  await expect.poll(() => page.locator('#same-prefix-heading').evaluate((heading) => Math.abs(
    heading.getBoundingClientRect().top - document.getElementById('thread').getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight)
  ))).toBeLessThanOrEqual(2);
  await opening.click();
  await expect.poll(() => page.locator('#opening-editor').evaluate((editor) => Math.abs(
    editor.getBoundingClientRect().top - document.getElementById('thread').getBoundingClientRect().top - TOCNavigator.getNavigationOffset(innerHeight)
  ))).toBeLessThanOrEqual(2);
  for (const [html, expected] of [
    ['<p>\n\nUpdated opening\nAnother line</p>', 'Updated opening'],
    [`<p>${'長'.repeat(150)}<br>Later body</p>`, `${'長'.repeat(80)}…`],
    ['<div>First block</div><div>Second block</div>', 'First block'],
    ['<p><br></p>', 'Untitled document'],
    ['<h1>Actual title</h1><p>Body opening</p>', 'Actual title']
  ]) {
    await page.locator('#opening-editor').evaluate((editor, html) => { editor.innerHTML = html; }, html);
    await expect(page.locator('.toc-item .toc-text').first()).toHaveText(expected);
    await expect(page.locator('.toc-item .toc-text').first()).toHaveAttribute('title', expected);
  }
});

test('standalone documents without h1 use their opening and numbered bold sections', async ({ page }) => {
  await openConversationFixture(page);
  await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
  await page.evaluate(() => {
    const section = document.createElement('section');
    section.id = 'standalone-document';
    section.innerHTML = '<div data-markdown-copy-content><div class="ProseMirror"><p>Standalone opening</p><p><strong>1. Section</strong></p><p>Body</p></div></div>';
    document.getElementById('app').append(section);
  });
  await expect(page.locator('.toc-group')).toHaveCount(1);
  await expect(page.locator('.toc-group-title')).toHaveText('Document');
  await expect(page.locator('.toc-group-prompt')).toHaveText('Standalone opening');
  await expect(page.locator('.toc-item .toc-text')).toHaveText(['Standalone opening', '1. Section']);
  await page.evaluate(() => { document.querySelector('#standalone-document p').textContent = 'Updated opening'; });
  await expect(page.locator('.toc-group-prompt')).toHaveText('Updated opening');
  await expect(page.locator('.toc-item .toc-text').first()).toHaveText('Updated opening');
  await page.evaluate(() => document.getElementById('standalone-document').remove());
  await expect(page.locator('.toc-group-title').first()).toHaveText('Prompt 1');
});

for (const kind of ['document', 'feed']) {
  test(`${kind} source detects its body on an unfamiliar URL and navigates both directions`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openConversationFixture(page);
    await expect(page.locator('#results')).toHaveClass(/\bpass\b/);
    await page.evaluate((mode) => {
      document.getElementById('thread').hidden = true;
      const main = document.createElement('main');
      main.id = 'adapter-fixture';
      const content = mode === 'document'
        ? '<section role="dialog"><div data-markdown-copy-content="true"><div class="ProseMirror" contenteditable="true"><h1>Document title</h1><h2>Upper destination</h2><p style="height:1200px">Document body</p><h2>Lower destination</h2><p style="height:1200px">Document end</p></div></div></section>'
        : '<article data-message-id="first"><button><h2>Quoted preview</h2></button><div data-message-id="first"><div data-content-search-unit-key="first"><div data-markdown-text-style="assistant-message"><h2>Upper destination</h2><p style="height:1200px">First message</p></div></div></div></article><article data-message-id="user"><div data-message-id="user"><div data-content-search-unit-key="user">Plain user message</div></div></article><article data-message-id="second"><div data-message-id="second"><div data-content-search-unit-key="second"><div data-markdown-text-style="assistant-message"><h2>Lower destination</h2><p style="height:1200px">Second message</p></div></div></div></article>';
      main.innerHTML = '<button><div class="ProseMirror"><h1>Card preview</h1></div></button><nav><h1>Navigation heading</h1></nav><div data-composer-markdown="true" class="ProseMirror"><h1>Composer heading</h1></div>' + (mode === 'feed' ? `<div class="messages-scroll" style="height:500px;overflow-y:auto">${content}</div>` : content);
      if (mode === 'document') main.querySelector('section').style.cssText = 'height:500px;overflow-y:auto';
      document.getElementById('app').append(main);
      history.pushState({}, '', `/new-content/${mode}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, kind);
    await expect(page.locator('.toc-group')).toHaveCount(kind === 'document' ? 1 : 3);
    await expect(page.locator('.toc-item')).toHaveCount(kind === 'document' ? 3 : 2);
    await expect(page.locator('#chatgpt-toc-sidebar')).not.toHaveAttribute('hidden');
    expect(await page.locator('#chatgpt-toc-sidebar').innerText()).not.toMatch(/Card preview|Quoted preview|Navigation heading|Composer heading/);
    for (const text of ['Upper destination', 'Lower destination', 'Upper destination']) {
      await page.locator('.toc-item').filter({ hasText: text }).click();
      await expect.poll(() => page.evaluate((label) => {
        const heading = [...document.querySelectorAll('#adapter-fixture h2')].find((e) => e.textContent === label);
        const scroller = document.querySelector('#adapter-fixture section,#adapter-fixture .messages-scroll') || document.getElementById('adapter-fixture');
        return Math.abs(heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientTop - TOCNavigator.getNavigationOffset(innerHeight));
      }, text)).toBeLessThanOrEqual(2);
    }
    expect(errors).toEqual([]);
  });
}

for (const width of [1280, 1920]) {
  test(`layout fixture preserves content width and top clearance at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(pathToFileURL(path.resolve(__dirname, 'layout-fixture.html')).href);
    const results = page.locator('#results');
    await expect(results).toHaveAttribute('data-result', 'PASS');
    expect(JSON.parse(await results.innerText()).passed).toBe(true);
  });

  test(`modern app shell and sibling composer respect the reserved width at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(pathToFileURL(path.resolve(__dirname, 'layout-fixture.html')).href);
    const dimensions = await page.evaluate(() => {
      const app = document.getElementById('app');
      app.replaceChildren();
      document.body.classList.add('chatgpt-toc-open', 'chatgpt-toc-conversation', 'chatgpt-toc-wide');
      const shell = document.createElement('div');
      shell.setAttribute('data-app-shell-frame', 'true');
      shell.style.width = '100vw';
      const titlebar = document.createElement('header');
      titlebar.setAttribute('data-app-shell-titlebar', 'true');
      titlebar.style.cssText = 'position:fixed;inset:0 0 auto;height:58px';
      shell.append(titlebar);
      const scroller = document.createElement('div');
      scroller.setAttribute('data-app-action-timeline-scroll', '');
      shell.append(scroller);
      app.append(shell);
      const createWrapper = () => {
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'width:100%;box-sizing:border-box;padding:0 20px;margin:auto;max-width:calc(var(--thread-content-responsive-max-width, 800px) + 40px)';
        return wrapper;
      };
      const wrapper = createWrapper();
      wrapper.setAttribute('data-thread-user-message-navigation-content', 'true');
      const thread = document.createElement('div');
      thread.setAttribute('data-chatgpt-conversation-selection-target', 'true');
      thread.setAttribute('data-thread-find-target', 'conversation');
      wrapper.append(thread);
      scroller.append(wrapper);
      const footer = document.createElement('div');
      footer.setAttribute('data-thread-scroll-footer', 'true');
      const composerWrapper = createWrapper();
      const composer = document.createElement('form');
      composer.setAttribute('data-chatgpt-composer', '');
      composer.setAttribute('data-chatgpt-toc-composer-width', '');
      composer.setAttribute('data-composer-placement', 'thread');
      composerWrapper.append(composer);
      footer.append(composerWrapper);
      scroller.append(footer);
      return {
        app: app.getBoundingClientRect().width,
        shell: shell.getBoundingClientRect().width,
        titlebarRight: titlebar.getBoundingClientRect().right,
        content: thread.getBoundingClientRect().width,
        composer: composer.getBoundingClientRect().width
      };
    });
    const wideWidth = Math.min(width * 0.8, width - 200 - 80);
    expect(dimensions.app).toBe(width - 200);
    expect(dimensions.shell).toBe(width - 200);
    expect(dimensions.titlebarRight).toBe(width - 200);
    expect(dimensions.content).toBeCloseTo(wideWidth, 0);
    expect(dimensions.composer).toBeCloseTo(wideWidth, 0);
  });
}
