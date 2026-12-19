// Conversation DOM discovery, synchronization, and TOC rendering.
(() => {
  'use strict';

  const shared = typeof module !== 'undefined' && module.exports
    ? require('./shared.js')
    : globalThis.TOCNavigator;
  const {
    SELECTORS,
    STRUCTURE_SETTLE_DELAY,
    getPromptText,
    elementMatchesOrContains,
    pairConversationMessages,
    shouldPreserveDisconnectedGroup,
    createArrow
  } = shared;
  const SOURCE_ROOTS = [SELECTORS.thread, SELECTORS.conversationScroll, shared.EDITOR_SELECTOR, shared.FEED_SELECTOR].join(',');
  const SOURCE_CONTENT = [SOURCE_ROOTS, SELECTORS.conversationIdentity, SELECTORS.conversationTurn,
    SELECTORS.userMessage, SELECTORS.assistantMessage].join(',');
  const VISIBILITY_ATTRIBUTES = new Set(['class', 'style', 'hidden', 'aria-hidden', 'inert', 'open', 'aria-modal']);

  const onlyTocClassesChanged = (element, oldValue) => {
    const classes = (value) => (value || '').split(/\s+/).filter((name) => name && !name.startsWith('chatgpt-toc-')).join(' ');
    return classes(element.getAttribute('class')) === classes(oldValue);
  };
  const headingKey = (heading) => JSON.stringify([heading.tagName, shared.getOutlineText(heading)]);

  // A message ID can change when ChatGPT remounts a whole turn. Only use
  // explicit turn identities, never a viewport index or the prompt text.
  function responseSlot(assistant) {
    const turn = assistant.closest('[data-turn-id],[data-turn-key]');
    const id = turn?.getAttribute('data-turn-id');
    const key = turn?.getAttribute('data-turn-key');
    return id ? `id:${id}` : key ? `key:${key}` : null;
  }

  const WRITING_REVISION_HIGHLIGHT = 'chatgpt-toc-writing-revision';
  const WRITING_EDITOR = '.writing-block-editor .ProseMirror[contenteditable="true"]';
  const LIVE_REVISION = 'span.text-info';
  const FADING_REVISION =
    'span.text-inherit.transition-colors.duration-relaxed.ease-basic[class~="motion-reduce:transition-none"]';
  const INLINE_WRITING_SURFACE = '[data-oai-writing-block-surface]';
  const EXPANDED_WRITING_BLOCK = 'data-writing-block-expanded';
  const WRITING_SURFACE = `${INLINE_WRITING_SURFACE},[${EXPANDED_WRITING_BLOCK}]`;
  const WRITING_WIDGET = '[data-client-defined-widget="writing_block"][data-id]';
  const WRITING_MESSAGE_ID = 'data-dil-message-id';

  function writingRevisionLocation(editor) {
    const expandedKey = editor.closest(`[${EXPANDED_WRITING_BLOCK}]`)?.getAttribute(EXPANDED_WRITING_BLOCK);
    let widget = editor.closest(WRITING_WIDGET);
    if (expandedKey && !widget) {
      // The portal key contains the widget ID. Its inline card is a placeholder while open.
      const widgetId = expandedKey.split('\n').at(-1);
      const placeholders = [...document.querySelectorAll(`${WRITING_WIDGET}[data-id="${CSS.escape(widgetId)}"]`)]
        .filter((element) => element.querySelector(INLINE_WRITING_SURFACE) &&
          !element.querySelector('.writing-block-editor'));
      if (placeholders.length === 1) [widget] = placeholders;
    }
    const messageId = widget?.closest(`[${WRITING_MESSAGE_ID}]`)?.getAttribute(WRITING_MESSAGE_ID);
    return messageId ? { messageId, widgetId: widget.getAttribute('data-id'), expandedKey } : null;
  }

  function sameWritingRevision(first, second) {
    return second?.messageId === first.messageId && second.widgetId === first.widgetId &&
      (!first.expandedKey || !second.expandedKey || first.expandedKey === second.expandedKey);
  }

  function revisionTextNodes(editor) {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let start = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const end = start + node.length;
      if (start !== end) nodes.push({ node, start, end });
      start = end;
    }
    return nodes;
  }

  function keepWritingRevisionHighlight() {
    const highlights = globalThis.CSS?.highlights;
    if (!highlights || typeof globalThis.Highlight !== 'function' ||
        globalThis.location?.hostname === 'gemini.google.com') return null;
    let revision = null;

    const clear = () => {
      revision = null;
      observer.disconnect();
      highlights.delete(WRITING_REVISION_HIGHLIGHT);
    };
    const detach = () => {
      revision.editor = null;
      observer.disconnect();
      highlights.delete(WRITING_REVISION_HIGHLIGHT);
    };
    const discardIfInactive = () => {
      if (!revision) return;
      if (revision.path !== location.pathname) {
        clear();
      } else if (revision.editor && (!revision.editor.isConnected || !revision.editor.isContentEditable)) {
        if (revision.location && revision.offsets) {
          detach();
        } else {
          clear();
        }
      }
    };

    const update = () => {
      const { editor } = revision;
      const text = editor.textContent;
      if (editor.querySelector(LIVE_REVISION)) {
        // A streaming revision may still change its text before its cue fades.
        if (revision.offsets) highlights.delete(WRITING_REVISION_HIGHLIGHT);
        revision.text = text;
        revision.offsets = null;
        return;
      }
      if (text !== revision.text) {
        clear();
        return;
      }

      const nodes = revisionTextNodes(editor);
      if (!revision.offsets) {
        // ChatGPT briefly switches its native diff spans to this class before unwrapping them.
        // Capture that transition so other uses of the generic text-info class stay untouched.
        revision.offsets = nodes.filter(({ node }) => node.parentElement.closest(FADING_REVISION))
          .map(({ start, end }) => ({ start, end }));
        if (!revision.offsets.length) {
          clear();
          return;
        }
        revision.location = writingRevisionLocation(editor);
      }

      // Rebuild the ranges when ProseMirror unwraps the spans or splits text nodes.
      const highlight = new Highlight();
      let index = 0;
      for (const { start, end } of revision.offsets) {
        while (nodes[index].end <= start) index++;
        const first = nodes[index];
        while (nodes[index].end < end) index++;
        const last = nodes[index];
        const range = document.createRange();
        range.setStart(first.node, start - first.start);
        range.setEnd(last.node, end - last.start);
        highlight.add(range);
      }
      highlights.set(WRITING_REVISION_HIGHLIGHT, highlight);
    };
    const observer = new MutationObserver(() => {
      discardIfInactive();
      if (revision?.editor) update();
    });

    const observeEditor = (editor) => {
      revision.editor = editor;
      revision.surface = editor.closest(WRITING_SURFACE);
      observer.observe(editor, {
        childList: true, characterData: true, subtree: true, attributes: true,
        attributeFilter: ['class', 'contenteditable']
      });
    };
    const start = (cue) => {
      const editor = cue?.closest(WRITING_EDITOR);
      if (!editor?.isConnected || editor === revision?.editor || !editor.closest(WRITING_SURFACE)) return;
      const location = writingRevisionLocation(editor);
      if (revision?.location && revision.offsets && sameWritingRevision(revision.location, location) &&
          editor.textContent === revision.text) {
        if (!revision.editor) observeEditor(editor);
        return;
      }
      clear();
      revision = { editor, path: globalThis.location.pathname, text: editor.textContent, offsets: null, location };
      observeEditor(editor);
    };
    const restore = () => {
      if (!revision) return;
      if (revision.editor) {
        if (!revision.offsets) return;
        const surface = revision.editor.closest(WRITING_SURFACE);
        const range = highlights.get(WRITING_REVISION_HIGHLIGHT)?.values().next().value;
        // Moving the same editor to or from the portal can collapse a live DOM Range.
        if (surface === revision.surface && !range?.collapsed) return;
        if (surface !== revision.surface && !revision.location) {
          clear();
          return;
        }
        const location = writingRevisionLocation(revision.editor);
        if (revision.location && !location) {
          detach();
          return;
        }
        if (revision.location && !sameWritingRevision(revision.location, location)) {
          clear();
          return;
        }
        revision.surface = surface;
        if (location?.expandedKey && revision.location) revision.location.expandedKey = location.expandedKey;
        update();
        return;
      }
      const candidates = [...document.querySelectorAll(WRITING_EDITOR)]
        .filter((editor) => editor.closest(WRITING_SURFACE) && shared.isTocContent(editor))
        .map((editor) => ({ editor, location: writingRevisionLocation(editor) }))
        .filter((candidate) => candidate.location?.widgetId === revision.location.widgetId);
      const same = candidates.find(({ location }) => sameWritingRevision(revision.location, location));
      if (!same) {
        if (candidates.length) clear();
        return;
      }
      if (same.editor.textContent !== revision.text) {
        clear();
        return;
      }
      if (same.location.expandedKey) revision.location.expandedKey = same.location.expandedKey;
      observeEditor(same.editor);
      if (!same.editor.querySelector(LIVE_REVISION)) update();
    };
    return {
      discardIfInactive,
      restore,
      handleMutation(record) {
        if ((record.attributeName === EXPANDED_WRITING_BLOCK || record.attributeName === WRITING_MESSAGE_ID) &&
            revision?.editor && record.target.contains(revision.editor) && revision.location) {
          const location = writingRevisionLocation(revision.editor);
          if (location && !sameWritingRevision(revision.location, location)) clear();
        }
        if (record.attributeName === 'class' && record.target.matches(LIVE_REVISION)) start(record.target);
        if (record.attributeName === 'contenteditable' && record.target.matches(WRITING_EDITOR)) {
          start(record.target.querySelector(LIVE_REVISION));
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(LIVE_REVISION)) start(node);
          else start(node.querySelector(`${WRITING_EDITOR} ${LIVE_REVISION}`));
        }
      },
      clearOnEdit(event) {
        if (revision?.editor.contains(event.target)) clear();
      }
    };
  }

  class ConversationMethods {
    observePage() {
      const writingRevision = keepWritingRevisionHighlight();
      const schedulePageSync = () => {
        writingRevision?.discardIfInactive();
        if (this.threadBindFrame !== null) return;
        this.threadBindFrame = requestAnimationFrame(() => {
          this.threadBindFrame = null;
          this.syncPageContext();
        });
      };
      this.pageObserver = new MutationObserver((records) => {
        writingRevision?.discardIfInactive();
        for (const record of records) {
          const element = record.target;
          if (!(element instanceof Element) || this.sidebar.contains(element) ||
              (record.attributeName === 'class' && onlyTocClassesChanged(element, record.oldValue))) continue;
          writingRevision?.handleMutation(record);
          const nodes = record.type === 'childList'
            ? [...record.addedNodes, ...record.removedNodes].filter((node) => node instanceof Element)
            : [];
          if (record.type === 'childList' && !nodes.length) continue;
          if (this.isComposerLayoutMutation(element, record.attributeName, nodes)) this.scheduleComposerLayout();
          if (element.closest(SELECTORS.composer)) continue;
          if (this.thread?.contains(element) && (record.attributeName === 'style' || nodes.length)) {
            this.invalidateActiveGeometry();
          }
          if (this.pageSourceMayHaveChanged(element, record.attributeName, nodes)) schedulePageSync();
        }
        writingRevision?.restore();
      });
      window.addEventListener('popstate', schedulePageSync);
      window.addEventListener('hashchange', schedulePageSync);
      // SPA routers may update history after their final DOM mutation. Unlike
      // popstate, currententrychange also covers pushState and replaceState.
      window.navigation?.addEventListener('currententrychange', schedulePageSync);
      window.addEventListener('resize', schedulePageSync, { passive: true });
      const syncEditedContent = (event) => {
        writingRevision?.clearOnEdit(event);
        const editor = event.target.closest?.(shared.EDITOR_SELECTOR);
        const card = event.target.closest?.(shared.WRITING_BLOCK_SELECTOR);
        if (this.thread && ((this.thread.contains(event.target) && (editor || card)) || card?.contains(this.thread))) {
          const assistant = shared.getConversationMessageOwner(event.target, SELECTORS.assistantMessage, this.thread);
          this.scheduleStructureSync(this.source?.kind === 'conversation' ? assistant : null);
        }
      };
      document.addEventListener('input', syncEditedContent, true);
      document.addEventListener('change', syncEditedContent, true);
      this.pageObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: [...shared.SOURCE_ATTRIBUTES, 'data-chatgpt-composer', 'data-thread-find-composer',
          'data-composer-placement', 'data-app-action-timeline-scroll', 'style', 'open', 'aria-modal',
          EXPANDED_WRITING_BLOCK, WRITING_MESSAGE_ID]
      });
    }

    pageSourceMayHaveChanged(element, attribute, nodes) {
      if (this.thread && !this.thread.isConnected) return true;
      const inSource = this.thread?.contains(element);
      if (!attribute) {
        const selector = inSource ? SOURCE_ROOTS : `${SOURCE_CONTENT},main,[role="main"]`;
        return nodes.some((node) => elementMatchesOrContains(node, selector));
      }
      if (VISIBILITY_ATTRIBUTES.has(attribute)) {
        if (this.thread && element.contains(this.thread)) return true;
        return !inSource && elementMatchesOrContains(element, SOURCE_CONTENT);
      }
      if (inSource) {
        return element === this.thread || element.matches(SOURCE_ROOTS) ||
          attribute === 'data-chatgpt-selection-conversation-id';
      }
      return elementMatchesOrContains(element, SOURCE_CONTENT) ||
        Boolean(element.closest(SOURCE_ROOTS));
    }

    syncPageContext() {
      const conversation = shared.findConversationRoot(document);
      const source = shared.findTocSource(document, conversation);
      this.conversationRoot = conversation;
      this.refreshAppRoot(conversation);
      this.bindCurrentThread(source);
      this.updateSidebarAvailability();
      this.updateEarlierPromptLoader();
      this.invalidateActiveGeometry();
    }

    bindCurrentThread(nextSource = shared.findTocSource(document)) {
      const pathname = globalThis.location?.pathname || '';
      if (!nextSource && this.source && this.sourcePath === pathname) {
        this.sourceAvailable = false;
        if (this.thread && !this.thread.isConnected && this.source.kind === 'conversation') {
          this.conversationObserver?.disconnect();
          this.conversationObserver = null;
          clearTimeout(this.structureSyncTimer);
          this.structureSyncTimer = null;
          this.structureSyncRequested = false;
          this.dirtyAssistants.clear();
          this.releaseLiveGroups(this.source);
          this.geometryResizeObserver?.disconnect();
          this.observedGeometryElements = null;
          this.activeGeometry = null;
          this.groupRecovery = null;
          this.thread = null;
          this.source = { kind: 'conversation', root: null };
        }
        return;
      }
      const nextThread = nextSource?.root || null;
      const nextIdentity = nextSource?.kind === 'conversation' ? this.getConversationIdentity(nextThread)
        : `${nextSource?.kind || 'none'}:${pathname}`;
      if (nextThread === this.thread && nextIdentity === this.conversationIdentity) {
        const restored = this.sourceAvailable === false;
        this.sourceAvailable = true;
        this.source = nextSource;
        this.sourcePath = pathname;
        if (restored) this.scheduleStructureSync();
        return;
      }

      this.conversationObserver?.disconnect();
      this.readingAnchor = null;
      this.manualScrollUntil = 0;
      const sameConversation = nextSource?.kind === 'conversation' && this.source?.kind === 'conversation' &&
        nextIdentity === this.conversationIdentity;
      if (sameConversation) {
        this.dirtyAssistants.clear();
        this.releaseLiveGroups(nextSource);
      } else this.clearConversation();
      this.thread = nextThread;
      this.source = nextSource;
      this.sourcePath = pathname;
      this.conversationIdentity = nextIdentity;
      this.sourceAvailable = Boolean(nextSource);

      if (!this.thread) {
        this.showStatus('No table of contents items', 'toc-empty');
        return;
      }

      this.scanConversation();
      this.conversationObserver = new MutationObserver((records) => this.handleConversationMutations(records));
      this.conversationObserver.observe(this.thread, {
        childList: true,
        characterData: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: shared.SOURCE_ATTRIBUTES,
        subtree: true
      });
    }

    getConversationIdentity(thread) {
      return shared.getConversationIdentity(thread, globalThis.location?.pathname || '');
    }

    releaseLiveGroups(source) {
      for (const group of [...this.groups]) {
        if (shouldPreserveDisconnectedGroup(group, source)) this.disconnectGroupFromTurn(group);
        else this.removeGroup(group);
      }
    }

    scanConversation() {
      const tocScrollState = this.captureTocScrollState();
      const responsePairs = this.collectResponsePairs();
      this.bindResponsePairs(responsePairs);
      this.rememberLiveGroupDestinations();
      this.updateGroupOrderAndLabels();
      this.updateEmptyState();
      this.restoreTocScrollState(tocScrollState);
      this.invalidateActiveGeometry();
    }

    bindResponsePairs(pairs) {
      const useSlots = this.source?.kind === 'conversation' && !this.thread.matches(SELECTORS.geminiHistory);
      const previous = new Map();
      const slots = new Set();
      const ambiguous = new Set();
      if (useSlots) {
        for (const group of this.groups) {
          if (!group.slot) continue;
          if (previous.has(group.slot)) ambiguous.add(group.slot);
          previous.set(group.slot, group);
        }
      }
      // Reserve exact matches first. A turn can contain several independent
      // responses, and a temporarily missing sibling must remain navigable.
      const matches = pairs.map(({ assistant, key }) => {
        const group = (key && this.turnKeyToGroup.get(key)) || this.turnToGroup.get(assistant);
        const slot = useSlots ? responseSlot(assistant) : null;
        if (slot) {
          if (slots.has(slot)) ambiguous.add(slot);
          slots.add(slot);
        }
        if (group?.slot) previous.delete(group.slot);
        return { group, slot };
      });
      pairs.forEach(({ assistant, prompt, key }, index) => {
        let { group, slot } = matches[index];
        if (!group && slot && !ambiguous.has(slot)) {
          const candidate = previous.get(slot);
          if (candidate && !candidate.assistant?.isConnected) group = candidate;
        }
        if (group) this.bindGroupToTurn(group, assistant, prompt, key || null);
        else group = this.addGroup(assistant, index, prompt, key || null);
        group.slot = slot;
      });
    }

    collectResponsePairs() {
      if (this.source && this.source.kind !== 'conversation') return shared.getSourceBlocks(this.source);
      const messages = shared.collectConversationMessages(this.thread);
      return pairConversationMessages(
        messages,
        (assistant) => this.getStableTurnKey(assistant),
        (message) => message.closest(SELECTORS.conversationTurn)
      );
    }

    getStableTurnKey(message) {
      if (!message) return null;
      if (message.matches?.('user-query,model-response-content') && message.closest?.(SELECTORS.geminiHistory)) {
        const turnId = message.closest('.conversation-container[id]')?.id;
        // A regenerated Gemini response can acquire a new message-content ID.
        // Its conversation container still identifies the same response slot.
        if (turnId) return `gemini:${message.matches('user-query') ? 'user' : 'response'}:${turnId}`;
        const responseId = message.querySelector?.('message-content[id]')?.id;
        return responseId ? `gemini:response:${responseId}` : null;
      }
      const messageId = message.getAttribute?.('data-message-id') ||
        message.getAttribute?.('data-chatgpt-selection-message-id') ||
        message.getAttribute?.('data-chatgpt-search-message-ids')?.trim().split(/\s+/)[0] ||
        message.querySelector?.('[data-message-id]')?.getAttribute('data-message-id') ||
        message.querySelector?.('[data-chatgpt-selection-message-id]')?.getAttribute('data-chatgpt-selection-message-id');
      if (messageId) return `message:${messageId}`;
      const turn = message.closest(SELECTORS.stableTurn);
      if (!turn) {
        const unitKey = message.getAttribute?.('data-chatgpt-search-unit-key');
        return unitKey ? `unit:${unitKey}` : null;
      }
      const turnMessageId = turn.getAttribute('data-message-id');
      if (turnMessageId) return `message:${turnMessageId}`;
      const turnId = turn.getAttribute('data-turn-id');
      const turnKey = turn.getAttribute('data-turn-key');
      const unitKey = message.getAttribute?.('data-chatgpt-search-unit-key');
      if (unitKey) return `unit:${turnId || turnKey || ''}:${unitKey}`;
      if (turnId) return `turn:${turnId}`;
      if (turnKey) return `turn:${turnKey}`;
      return null;
    }

    handleConversationMutations(records) {
      if (this.source && this.source.kind !== 'conversation') {
        this.dirtyAssistants ||= new Set();
        this.groups.forEach((group) => {
          if (group.assistant && records.some((record) => group.assistant.contains(record.target))) this.dirtyAssistants.add(group.assistant);
        });
        this.scheduleStructureSync();
        return;
      }
      const turnsToReconcile = new Set();
      const immediateTurns = new Set();
      let structureChanged = false;
      for (const record of records) {
        const element = record.target instanceof Element ? record.target : record.target.parentElement;
        if (!element || element.closest(SELECTORS.composer) ||
            (record.attributeName === 'class' && onlyTocClassesChanged(element, record.oldValue))) continue;
        const assistant = shared.getConversationMessageOwner(element, SELECTORS.assistantMessage, this.thread);
        const user = shared.getConversationMessageOwner(element, SELECTORS.userMessage, this.thread);
        const editor = element.closest(shared.EDITOR_SELECTOR);
        const heading = element.closest(SELECTORS.headings);
        if ((assistant && !this.turnToGroup.has(assistant)) || (user && !this.promptToGroups.has(user))) structureChanged = true;
        if (record.type === 'characterData') {
          if (assistant && editor) turnsToReconcile.add(assistant);
          else if (assistant && heading && !heading.hasAttribute('data-conversation-role')) this.updateHeading(heading);
          if (user) this.updatePrompt(user);
          continue;
        }
        if (record.type === 'attributes') {
          if (shared.MESSAGE_ATTRIBUTES.includes(record.attributeName) ||
              element.matches(`${SELECTORS.userMessage},${SELECTORS.assistantMessage}`) || (!assistant && !user)) structureChanged = true;
          if (assistant) turnsToReconcile.add(assistant);
          if (user) this.updatePrompt(user);
          continue;
        }
        const changedNodes = [...record.addedNodes, ...record.removedNodes];
        if (changedNodes.some((node) =>
          elementMatchesOrContains(node, SELECTORS.assistantMessage) ||
          elementMatchesOrContains(node, SELECTORS.userMessage)
        ) || (!assistant && !user)) structureChanged = true;
        if (assistant && (editor || heading || changedNodes.some((node) =>
          elementMatchesOrContains(node, SELECTORS.headings) || elementMatchesOrContains(node, shared.EDITOR_SELECTOR)))) {
          if (!editor && !changedNodes.some((node) => elementMatchesOrContains(node, shared.EDITOR_SELECTOR))) immediateTurns.add(assistant);
          else turnsToReconcile.add(assistant);
        }
        if (user) this.updatePrompt(user);
      }
      turnsToReconcile.forEach((assistant) => this.scheduleStructureSync(assistant));
      if (immediateTurns.size) {
        const tocScrollState = this.captureTocScrollState();
        immediateTurns.forEach((assistant) => this.reconcileAssistantTurn(assistant, false));
        this.restoreTocScrollState(tocScrollState);
      }
      if (structureChanged) this.scheduleStructureSync();
      if (this.pendingNavigationRequestId !== null && (structureChanged || turnsToReconcile.size)) this.flushStructureSync();
    }

    scheduleStructureSync(assistant = null) {
      this.dirtyAssistants ||= new Set();
      if (assistant) this.dirtyAssistants.add(assistant);
      else this.structureSyncRequested = true;
      // Coalesce updates without postponing the scan indefinitely during a
      // stream or repeated editor changes.
      if (this.structureSyncTimer != null) return;
      this.structureSyncTimer = setTimeout(() => {
        this.structureSyncTimer = null;
        this.flushStructureSync();
      }, STRUCTURE_SETTLE_DELAY);
    }

    flushStructureSync() {
      clearTimeout(this.structureSyncTimer);
      this.structureSyncTimer = null;
      if (this.structureSyncRequested) { this.syncConversationStructure(); return; }
      const assistants = [...(this.dirtyAssistants || [])];
      this.dirtyAssistants?.clear();
      if (!assistants.length) return;
      const tocScrollState = this.captureTocScrollState();
      assistants.forEach((assistant) => {
        if (assistant.isConnected && this.turnToGroup.has(assistant)) this.reconcileAssistantTurn(assistant, false);
      });
      this.restoreTocScrollState(tocScrollState);
    }

    syncConversationStructure(options = {}) {
      clearTimeout(this.structureSyncTimer);
      this.structureSyncTimer = null;
      this.structureSyncRequested = false;
      // An invisible thread can continue to replace answers without reaching
      // the normal cleanup at the end of a successful scan.
      for (const assistant of this.dirtyAssistants) {
        if (!assistant.isConnected || !this.thread?.contains(assistant)) this.dirtyAssistants.delete(assistant);
      }
      if (!this.thread?.isConnected) {
        this.syncPageContext();
        return;
      }
      if (!shared.isTocContent(this.thread)) return;

      const tocScrollState = this.captureTocScrollState();
      const responsePairs = this.collectResponsePairs();
      const allAssistants = responsePairs.map((pair) => pair.assistant);
      const liveAssistants = new Set(allAssistants);
      const groupsPerTurn = new Map();
      for (const { turn } of this.groups) if (turn) groupsPerTurn.set(turn, (groupsPerTurn.get(turn) || 0) + 1);
      const pairsByTurn = new Map();

      for (const { assistant, prompt } of responsePairs) {
        const turn = assistant.closest(SELECTORS.conversationTurn);
        if (turn) {
          if (!pairsByTurn.has(turn)) pairsByTurn.set(turn, []);
          pairsByTurn.get(turn).push(prompt);
        }
      }
      this.bindResponsePairs(responsePairs);

      for (const group of [...this.groups]) {
        if (group.assistant && !liveAssistants.has(group.assistant)) {
          // A single live response slot replaced in place is regeneration,
          // whereas an omitted whole turn is eligible for history retention.
          const replacedSlot = group.turn?.isConnected && groupsPerTurn.get(group.turn) === 1 &&
            pairsByTurn.get(group.turn)?.some((prompt) => !group.prompt || prompt === group.prompt);
          if (replacedSlot || (group.assistant.isConnected && this.thread.contains(group.assistant))) this.removeGroup(group);
          else if (shouldPreserveDisconnectedGroup(group, this.source)) this.disconnectGroupFromTurn(group);
          else this.removeGroup(group);
        }
      }

      const seenGroups = new Set();
      const orderedGroups = [];
      responsePairs.forEach(({ assistant, key }) => {
        const group = (key && this.turnKeyToGroup.get(key)) || this.turnToGroup.get(assistant);
        if (group && !seenGroups.has(group)) {
          seenGroups.add(group);
          orderedGroups.push(group);
        }
      });
      this.rememberLiveGroupDestinations();
      this.updateGroupOrderAndLabels(orderedGroups);
      this.dirtyAssistants?.clear();
      this.updateEmptyState();
      this.restoreTocScrollState(tocScrollState);
      this.invalidateActiveGeometry();
    }

    rememberLiveGroupDestinations() {
      const geometry = this.getNavigationGeometry();
      if (!geometry) return;
      for (const group of this.groups) this.rememberGroupDestination(group, null, geometry);
    }

    addGroup(assistant, index = this.groups.length, prompt = null, key = this.getStableTurnKey(assistant)) {
      if (assistant && this.turnToGroup.has(assistant)) return this.turnToGroup.get(assistant);
      if (key && this.turnKeyToGroup.has(key)) {
        const group = this.turnKeyToGroup.get(key);
        this.rebindGroup(group, assistant);
        this.setGroupPrompt(group, prompt);
        return group;
      }

      const section = document.createElement('section');
      section.className = 'toc-group';
      const header = document.createElement('div');
      header.className = 'toc-group-header';
      header.tabIndex = 0;
      header.setAttribute('role', 'button');
      header.setAttribute('aria-expanded', 'true');

      const textWrapper = document.createElement('span');
      textWrapper.className = 'toc-group-text';
      const title = document.createElement('span');
      title.className = 'toc-group-title';
      const promptText = document.createElement('span');
      promptText.className = 'toc-group-prompt';
      textWrapper.append(title, promptText);

      const collapse = document.createElement('button');
      collapse.type = 'button';
      collapse.className = 'toc-group-collapse-icon';
      collapse.setAttribute('aria-label', 'Collapse prompt headings');
      collapse.append(createArrow('down'));

      const content = document.createElement('div');
      content.className = 'toc-group-content';
      header.append(textWrapper, collapse);
      section.append(header, content);

      const group = {
        key: null,
        assistant: null,
        prompt: null,
        headings: [],
        section,
        header,
        title,
        promptText,
        promptTextCaptured: false,
        contentCaptured: Boolean(assistant || prompt),
        collapse,
        content,
        lastKnownScrollTop: null
      };
      this.groups.splice(Math.min(index, this.groups.length), 0, group);
      this.tocContent.append(section);
      this.bindGroupToTurn(group, assistant, prompt, key);
      return group;
    }

    rebindGroup(group, assistant) {
      this.bindGroupToTurn(group, assistant, group.prompt, this.getStableTurnKey(assistant) || group.key);
    }

    bindGroupToTurn(group, assistant, prompt, key) {
      const needsOutlineSync = assistant && (assistant !== group.assistant || this.dirtyAssistants?.has(assistant));
      if (group.assistant && group.assistant !== assistant) this.cacheGroupHeadings(group);
      const previousGroup = assistant ? this.turnToGroup.get(assistant) : null;
      if (previousGroup && previousGroup !== group) {
        previousGroup.headings = previousGroup.headings.filter((heading) => {
          if (heading.closest?.(SELECTORS.assistantMessage) !== assistant) return true;
          this.removeHeading(heading);
          return false;
        });
        if (previousGroup.assistant === assistant) previousGroup.assistant = null;
        if (key && previousGroup.key === key) {
          if (this.turnKeyToGroup.get(key) === previousGroup) this.turnKeyToGroup.delete(key);
          previousGroup.key = null;
        }
      }
      if (group.assistant && group.assistant !== assistant) this.turnToGroup.delete(group.assistant);
      if (group.key && group.key !== key && this.turnKeyToGroup.get(group.key) === group) {
        this.turnKeyToGroup.delete(group.key);
      }
      group.assistant = assistant;
      if (assistant) group.turn = assistant.closest?.(SELECTORS.conversationTurn) || null;
      group.key = key;
      if (assistant || prompt) group.contentCaptured = true;
      if (assistant) this.turnToGroup.set(assistant, group);
      if (key) this.turnKeyToGroup.set(key, group);
      this.setGroupPrompt(group, prompt);
      if (assistant && this.source && this.source.kind !== 'conversation' &&
          (this.source.kind === 'document' || !group.promptTextCaptured)) {
        const label = this.source.kind === 'document' ? shared.getEditorTitle(assistant) : assistant.textContent;
        group.promptText.textContent = shared.truncateText(label);
        group.promptText.hidden = !group.promptText.textContent;
        group.promptTextCaptured = Boolean(group.promptText.textContent);
      }
      if (needsOutlineSync) this.reconcileAssistantTurn(assistant, false);
    }

    disconnectGroupFromTurn(group) {
      if (group.prompt) {
        this.detachPrompt(group, group.prompt);
        group.prompt = null;
      }
      if (group.assistant) {
        this.turnToGroup.delete(group.assistant);
        group.assistant = null;
      }
      group.turn = null;
      this.cacheGroupHeadings(group);
    }

    cacheGroupHeadings(group) {
      group.headings = group.headings.map((heading) => {
        if (shared.isCachedOutlineTarget(heading)) return heading;
        const cached = shared.cacheOutlineTarget(heading);
        this.reassignHeadingItem(group, heading, cached);
        return cached;
      });
    }

    restoreCachedHeadingItems(group, current) {
      if (!group.headings.some(shared.isCachedOutlineTarget)) return;
      const currentByKey = new Map();
      for (const heading of current) {
        const key = headingKey(heading);
        if (!currentByKey.has(key)) currentByKey.set(key, { headings: [], index: 0 });
        currentByKey.get(key).headings.push(heading);
      }
      group.headings = group.headings.map((cached) => {
        if (!shared.isCachedOutlineTarget(cached)) return cached;
        const matches = currentByKey.get(headingKey(cached));
        const heading = matches?.headings[matches.index++];
        if (!heading) return cached;
        this.reassignHeadingItem(group, cached, heading);
        return heading;
      });
    }

    reassignHeadingItem(group, previous, heading) {
      if (!shared.isCachedOutlineTarget(previous) && !shared.isTextOutlineTarget(previous)) {
        this.headingObserver?.unobserve(previous);
      }
      const item = this.headingToTocItem.get(previous);
      if (item) {
        this.headingToTocItem.delete(previous);
        this.headingToTocItem.set(heading, item);
        this.tocItemToHeading.set(item, heading);
      }
      this.headingToGroup.delete(previous);
      this.headingToGroup.set(heading, group);
      if (this.collapsedHeadings.delete(previous)) this.collapsedHeadings.add(heading);
      if (this.activeHeading === previous) this.activeHeading = heading;
      if (!shared.isCachedOutlineTarget(heading) && !shared.isTextOutlineTarget(heading)) {
        this.headingObserver?.observe(heading);
      }
    }

    removeGroup(group) {
      group.headings.forEach((heading) => this.removeHeading(heading));
      group.headings = [];
      if (group.prompt) {
        this.detachPrompt(group, group.prompt);
      }
      if (group.assistant) this.turnToGroup.delete(group.assistant);
      group.turn = null;
      group.prompt = null;
      group.assistant = null;
      if (group.key && this.turnKeyToGroup.get(group.key) === group) {
        this.turnKeyToGroup.delete(group.key);
      }
      group.section.remove();
      this.groups = this.groups.filter((candidate) => candidate !== group);
      if (this.activeGroup === group) this.setActive(null, null);
    }

    setGroupPrompt(group, prompt) {
      const promptKey = prompt ? this.getStableTurnKey?.(prompt) : null;
      const samePromptKey = promptKey && group.promptKey && promptKey === group.promptKey;
      const promptChanged = prompt && prompt !== group.prompt && !samePromptKey &&
        (group.prompt?.isConnected || (promptKey && group.promptKey && promptKey !== group.promptKey));
      if (promptChanged) {
        group.promptTextCaptured = false;
        group.promptText.textContent = '';
      }
      if (promptKey) group.promptKey = promptKey;
      if (group.prompt !== prompt) {
        if (group.prompt) this.detachPrompt(group, group.prompt);
        group.prompt = prompt;
        if (prompt) {
          let promptGroups = this.promptToGroups.get(prompt);
          if (!promptGroups) {
            promptGroups = new Set();
            this.promptToGroups.set(prompt, promptGroups);
            this.promptObserver?.observe(prompt);
          }
          promptGroups.add(group);
        }
      }
      if (prompt && !group.promptTextCaptured) {
        const text = getPromptText(prompt);
        if (text) {
          group.promptText.textContent = text;
          group.promptTextCaptured = true;
        }
      }
      const hidePrompt = !group.promptText.textContent;
      if (group.promptText.hidden !== hidePrompt) group.promptText.hidden = hidePrompt;
    }

    detachPrompt(group, prompt) {
      const promptGroups = this.promptToGroups.get(prompt);
      promptGroups?.delete(group);
      if (!promptGroups?.size) {
        this.promptObserver?.unobserve(prompt);
        this.promptToGroups.delete(prompt);
      }
    }

    updatePrompt(prompt) {
      this.promptToGroups.get(prompt)?.forEach((group) => {
        if (group.promptTextCaptured) return;
        const text = getPromptText(prompt);
        if (!text) return;
        group.promptText.textContent = text;
        group.promptTextCaptured = true;
        group.promptText.hidden = !group.promptText.textContent;
      });
    }

    updateGroupOrderAndLabels(fallbackOrder = this.groups) {
      const groups = new Set(this.groups);
      const live = [...new Set(fallbackOrder)].filter((group) => groups.has(group));
      const liveSet = new Set(live);
      const previous = (this.groupOrder || [...this.groups].sort((left, right) =>
        Number.isFinite(left.lastKnownScrollTop) && Number.isFinite(right.lastKnownScrollTop) &&
        Math.abs(left.lastKnownScrollTop - right.lastKnownScrollTop) > 2 ? left.lastKnownScrollTop - right.lastKnownScrollTop : 0))
        .filter((group) => groups.has(group));
      const previousSet = new Set(previous);
      const knownLive = live.filter((group) => previousSet.has(group));
      let liveIndex = 0;
      const ordered = previous.map((group) => liveSet.has(group) ? knownLive[liveIndex++] : group);
      let earlier = null;
      let nextKnown = 0;
      for (const group of live) {
        if (group === knownLive[nextKnown]) {
          nextKnown++;
          earlier = group;
          continue;
        }
        const next = knownLive[nextKnown];
        const position = Number.isFinite(group.lastKnownScrollTop) ? ordered.findIndex((candidate) =>
          !liveSet.has(candidate) && Number.isFinite(candidate.lastKnownScrollTop) && candidate.lastKnownScrollTop - group.lastKnownScrollTop > 2) : -1;
        const index = position >= 0 ? position : next ? ordered.indexOf(next) : earlier ? ordered.indexOf(earlier) + 1 : ordered.length;
        ordered.splice(index, 0, group);
        earlier = group;
      }
      this.groups = ordered;
      this.groupOrder = [...ordered];
      let nextSection = this.earlierPromptLoader?.isConnected ? this.earlierPromptLoader.nextElementSibling :
        this.tocContent.firstElementChild;
      this.groups.forEach((group, index) => {
        const title = this.source?.kind === 'document' ? 'Document'
          : `${this.source?.kind === 'feed' ? 'Message' : 'Prompt'} ${index + 1}`;
        if (group.title.textContent !== title) group.title.textContent = title;
        if (group.section !== nextSection) this.tocContent.insertBefore(group.section, nextSection || null);
        nextSection = group.section.nextElementSibling;
      });
      this.updateEarlierPromptLoader();
    }

    updateEarlierPromptLoader() {
      const shouldShow = this.hasEarlierConversationTurns();
      if (!shouldShow) {
        this.earlierPromptLoader?.remove();
        return;
      }

      if (!this.earlierPromptLoader) {
        const loader = document.createElement('button');
        loader.type = 'button';
        loader.className = 'toc-load-earlier';
        loader.textContent = 'Go to conversation start';
        loader.setAttribute('aria-label', 'Go to conversation start');
        this.earlierPromptLoader = loader;
      }
      if (!this.earlierPromptLoader.isConnected) this.tocContent.prepend(this.earlierPromptLoader);
    }

    hasEarlierConversationTurns() {
      if (this.source?.kind !== 'conversation' || !this.thread?.isConnected) return false;
      // Cached earlier groups can outlive the DOM nodes that ChatGPT virtualizes.
      const firstLiveGroup = this.groups.findIndex((group) =>
        group.prompt?.isConnected || group.assistant?.isConnected);
      if (firstLiveGroup > 0) return true;

      const firstTurn = this.thread.querySelector(SELECTORS.conversationTurn);
      if (!firstTurn) return false;
      // The current virtualizer reserves omitted turns with a leading inline
      // margin inside its relative, fixed-height list. This offset is independent
      // of scrollTop, so scrolling within a fully rendered response is ignored.
      for (let element = firstTurn; element && element !== this.thread; element = element.parentElement) {
        const parent = element.parentElement;
        if (parseFloat(element.style.marginTop) > 2 && parent?.style.height &&
            parent.classList.contains('relative') && parent.classList.contains('shrink-0')) return true;
      }
      return false;
    }

    reconcileAssistantTurn(assistant, preserveScroll = true) {
      const group = this.turnToGroup.get(assistant);
      if (!group || !assistant.isConnected) return;
      const tocScrollState = preserveScroll && this.captureTocScrollState();
      const current = shared.collectOutlineTargets(assistant);
      this.restoreCachedHeadingItems(group, current);
      const currentSet = new Set(current);
      for (const heading of group.headings) if (!currentSet.has(heading)) this.removeHeading(heading);

      let next = group.content.firstElementChild;
      for (const heading of current) {
        const item = this.headingToTocItem.get(heading) || this.addHeading(group, heading);
        this.updateHeading(heading, false);
        if (item !== next) group.content.insertBefore(item, next);
        next = item.nextElementSibling;
      }
      group.headings = current;
      this.refreshHeadingHierarchy(group);
      this.restoreTocScrollState(tocScrollState);
      this.invalidateActiveGeometry();
    }

    addHeading(group, heading) {
      const item = document.createElement('div');
      item.className = 'toc-item';
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      const text = document.createElement('span');
      text.className = 'toc-text';
      text.textContent = shared.getOutlineText(heading);
      text.title = text.textContent;
      item.append(text);

      this.headingToGroup.set(heading, group);
      this.headingToTocItem.set(heading, item);
      this.tocItemToHeading.set(item, heading);
      if (!shared.isTextOutlineTarget(heading)) this.headingObserver?.observe(heading);
      return item;
    }

    // Callers replace the group's array once per batch, including full removal.
    removeHeading(heading) {
      if (!shared.isCachedOutlineTarget(heading) && !shared.isTextOutlineTarget(heading)) this.headingObserver?.unobserve(heading);
      const item = this.headingToTocItem.get(heading);
      item?.remove();
      this.headingToTocItem.delete(heading);
      this.headingToGroup.delete(heading);
      if (item) this.tocItemToHeading.delete(item);
      this.collapsedHeadings.delete(heading);
      if (this.activeHeading === heading) this.setActive(null, this.activeGroup);
    }

    updateHeading(heading, preserveScroll = true) {
      const item = this.headingToTocItem.get(heading);
      if (!item) {
        const assistant = heading.closest(SELECTORS.assistantMessage);
        if (assistant) this.reconcileAssistantTurn(assistant);
        return;
      }
      const text = item.querySelector('.toc-text');
      const label = shared.getOutlineText(heading);
      if (text.textContent === label) return;
      const tocScrollState = preserveScroll && this.captureTocScrollState();
      text.textContent = label;
      text.title = label;
      this.restoreTocScrollState(tocScrollState);
    }

    refreshHeadingHierarchy(group) {
      group.headings.forEach((heading, index) => {
        const item = this.headingToTocItem.get(heading);
        const level = shared.getOutlineLevel(heading);
        const next = group.headings[index + 1];
        const hasChildren = Boolean(next && shared.getOutlineLevel(next) > level);
        if (!item.classList.contains(`toc-h${level}`)) {
          item.classList.remove('toc-h1', 'toc-h2', 'toc-h3', 'toc-h4', 'toc-h5', 'toc-h6');
          item.classList.add(`toc-h${level}`);
        }
        const label = `Go to ${shared.getOutlineText(heading) || heading.tagName}`;
        if (item.getAttribute('aria-label') !== label) item.setAttribute('aria-label', label);
        const expanded = String(!this.collapsedHeadings.has(heading));
        if (hasChildren) {
          if (item.getAttribute('aria-expanded') !== expanded) item.setAttribute('aria-expanded', expanded);
        }
        else item.removeAttribute('aria-expanded');

        let collapse = item.querySelector('.toc-collapse-icon');
        if (hasChildren && !collapse) {
          collapse = document.createElement('button');
          collapse.type = 'button';
          collapse.className = 'toc-collapse-icon';
          collapse.setAttribute('aria-label', 'Collapse subheadings');
          item.append(collapse);
        } else if (!hasChildren && collapse) {
          collapse.remove();
          this.collapsedHeadings.delete(heading);
          collapse = null;
        }
        if (collapse) this.setArrow(collapse, this.collapsedHeadings.has(heading));
      });
      this.updateHeadingVisibility(group);
    }

    setArrow(container, collapsed) {
      const action = collapsed ? 'Expand' : 'Collapse';
      const label = `${action} ${container.closest('.toc-item') ? 'subheadings' : 'prompt headings'}`;
      if (container.firstElementChild && container.getAttribute('aria-label') === label) return;
      container.replaceChildren(createArrow(collapsed ? 'right' : 'down'));
      container.setAttribute('aria-label', label);
    }

    updateHeadingVisibility(group) {
      const collapsedLevels = [];
      group.headings.forEach((heading) => {
        const level = shared.getOutlineLevel(heading);
        while (collapsedLevels.length && collapsedLevels.at(-1) >= level) collapsedLevels.pop();
        const item = this.headingToTocItem.get(heading);
        const hidden = collapsedLevels.length > 0;
        if (item.hidden !== hidden) item.hidden = hidden;
        if (this.collapsedHeadings.has(heading)) collapsedLevels.push(level);
      });
    }

    updateEmptyState() {
      const status = this.tocContent.querySelector('.toc-status');
      if (this.groups.length) status?.remove();
      else this.showStatus('No responses found', 'toc-empty');
    }

    showStatus(message, className) {
      this.tocContent.replaceChildren();
      const status = document.createElement('div');
      status.className = `toc-status ${className}`;
      status.textContent = message;
      this.tocContent.append(status);
    }

    clearConversation() {
      clearTimeout(this.structureSyncTimer);
      this.structureSyncTimer = null;
      this.structureSyncRequested = false;
      this.dirtyAssistants?.clear();
      this.smoothScrollCleanup?.(true);
      this.navigationRequestId += 1;
      this.pendingNavigationRequestId = null;
      this.groupRecovery = null;
      this.headingObserver?.disconnect();
      this.promptObserver?.disconnect();
      this.geometryResizeObserver?.disconnect();
      this.observedGeometryElements = null;
      this.activeGeometry = null;
      this.groups.forEach((group) => group.section.remove());
      this.earlierPromptLoader?.remove();
      this.earlierPromptLoader = null;
      this.earlierPromptLoadRequestId += 1;
      this.groups = [];
      this.groupOrder = [];
      this.turnToGroup = new WeakMap();
      this.turnKeyToGroup = new Map();
      this.promptToGroups = new WeakMap();
      this.headingToGroup = new WeakMap();
      this.headingToTocItem = new WeakMap();
      this.tocItemToHeading = new WeakMap();
      this.activeHeading = null;
      this.activeGroup = null;
    }
  }

  const conversationMethods = Object.getOwnPropertyDescriptors(ConversationMethods.prototype);
  delete conversationMethods.constructor;
  globalThis.TOCNavigator = globalThis.TOCNavigator || {};
  globalThis.TOCNavigator.conversationMethods = conversationMethods;
  if (typeof module !== 'undefined' && module.exports) module.exports = conversationMethods;
})();
