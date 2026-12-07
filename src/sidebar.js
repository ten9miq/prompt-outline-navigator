// Sidebar creation, visibility, layout integration, and theme synchronization.
(() => {
  'use strict';

  const shared = typeof module !== 'undefined' && module.exports
    ? require('./shared.js')
    : globalThis.TOCNavigator;
  const {
    SELECTORS,
    SIDEBAR_VISIBILITY_KEY,
    SIDEBAR_WIDTH_KEY,
    elementMatchesOrContains,
    resolveDarkTheme,
    isTocScrolledToEnd,
    createPinIcon
  } = shared;

  const COMPOSER_WIDTH_ATTRIBUTE = 'data-chatgpt-toc-composer-width';
  const COMPOSER_PANE = 'main,[role="main"],aside,[role="complementary"],nav,dialog,[role="dialog"],[role="alertdialog"],[data-app-action-timeline-scroll],[data-app-shell-focus-area],[data-app-shell-frame],.chatgpt-toc-app-root';
  const SIDE_PANEL = 'aside,nav,[role="navigation"],[role="complementary"],[data-app-shell-left-panel-appearance],[data-app-shell-right-panel]';
  const TOC_HOVER_LAYER = 'body:not(.chatgpt-toc-open) :is(#chatgpt-toc-sidebar,#chatgpt-toc-hover-edge)';
  const TOOLTIP = '[role="tooltip"]';
  const POPUP = `dialog,[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],${TOOLTIP},[popover]`;
  const POPUP_HIT_REGION = `${POPUP},[data-radix-popper-content-wrapper]:has(${POPUP})`;
  const TOOLTIP_HIT_REGION = `${TOOLTIP},[data-radix-popper-content-wrapper]:has(${TOOLTIP})`;
  const NATIVE_MODAL = 'dialog:modal';
  const ARIA_MODAL = '[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]';
  const LOCKING_POPUP = 'dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],:popover-open';
  const COMPOSER_CONTROL = 'textarea,input[type="text"],input[type="submit"],[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],button,[role="button"]';
  const COMPOSER_LAYERS = `${SELECTORS.composer},${SIDE_PANEL},${POPUP}`;
  const COMPOSER_PLACEMENT_ATTRIBUTES = new Set(['data-chatgpt-composer', 'data-thread-find-composer', 'data-composer-placement']);
  const LAYOUT_ATTRIBUTES = new Set(['class', 'style', 'hidden', 'aria-hidden', 'inert', 'open', 'aria-modal', 'role']);
  const EDGE_TOLERANCE = 1;

  function setComposerWidth(roots, width) {
    for (const element of roots) {
      if (width === null) element.removeAttribute(COMPOSER_WIDTH_ATTRIBUTE);
      else if (element.getAttribute(COMPOSER_WIDTH_ATTRIBUTE) !== width) {
        element.setAttribute(COMPOSER_WIDTH_ATTRIBUTE, width);
      }
    }
  }

  function composerControlsAreClear(composer) {
    const viewport = { top: 0, bottom: document.documentElement.clientHeight };
    const verticalClips = new Map([[document.body, viewport]]);
    const visibleRange = (element) => {
      if (verticalClips.has(element)) return verticalClips.get(element);
      let range = visibleRange(element.parentElement);
      const style = getComputedStyle(element);
      if (style.overflowY !== 'visible' && style.display !== 'contents') {
        const box = element.getBoundingClientRect();
        range = { top: Math.max(range.top, box.top), bottom: Math.min(range.bottom, box.bottom) };
      }
      verticalClips.set(element, range);
      return range;
    };
    for (const control of composer.querySelectorAll(COMPOSER_CONTROL)) {
      const box = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      if (box.width < 1 || style.visibility !== 'visible' ||
          style.pointerEvents === 'none' || style.opacity === '0') continue;
      // An expanded draft can be much taller than its scrollport. Probe only
      // within the visible strip, including while a composer is expanding.
      const clip = visibleRange(control.parentElement);
      const top = Math.max(clip.top, box.top);
      const bottom = Math.min(clip.bottom, box.bottom);
      if (bottom <= top) continue;
      const y = (top + bottom) / 2;
      const inset = Math.min(8, box.width / 2);
      const xs = control.matches('button,[role="button"],input[type="submit"]')
        ? [(box.left + box.right) / 2]
        : [box.left + inset, (box.left + box.right) / 2, box.right - inset];
      for (const x of xs) {
        const hits = document.elementsFromPoint(x, y);
        const hit = hits.find((element) => {
          if (element.closest(TOC_HOVER_LAYER)) return false;
          // Include the popup's positioning wrapper when skipping unrelated overlays.
          const layer = element.closest(POPUP_HIT_REGION);
          return !layer || layer.contains(composer) || (composer.contains(layer) && !layer.matches(TOOLTIP_HIT_REGION));
        });
        // An external surface obstructs a control only if the control is
        // actually present beneath it in the hit stack.
        if (hit && !composer.contains(hit) && hits.some((element) => control.contains(element))) return false;
      }
    }
    return true;
  }

  function measureComposer(composer, pane, roots, panels) {
    const viewport = window.visualViewport;
    const leftEdge = viewport?.offsetLeft ?? 0;
    const rightEdge = leftEdge + (viewport?.width ?? document.documentElement.clientWidth);
    const box = composer.getBoundingClientRect();
    const boundary = pane.getBoundingClientRect();
    let left = Math.max(boundary.left, leftEdge);
    let right = Math.min(boundary.right, rightEdge);
    const center = (left + right) / 2;
    const popup = composer.closest(POPUP);
    for (const panel of panels) {
      if (panel.contains(composer) || composer.contains(panel) || panel.closest(POPUP) !== popup) continue;
      const bounds = panel.getBoundingClientRect();
      const style = getComputedStyle(panel);
      if (!bounds.width || bounds.bottom <= box.top || bounds.top >= box.bottom ||
          style.visibility !== 'visible' || style.opacity === '0') continue;
      // Only lanes on either side of the pane constrain its horizontal span.
      if (bounds.right <= center) left = Math.max(left, bounds.right);
      if (bounds.left >= center) right = Math.min(right, bounds.left);
    }
    // Overflow clipping can be tighter than the semantic conversation pane.
    for (let parent = composer.parentElement; parent && parent !== pane; parent = parent.parentElement) {
      if (roots.includes(parent) || !/^(auto|clip|hidden|scroll)$/.test(getComputedStyle(parent).overflowX)) continue;
      const clip = parent.getBoundingClientRect();
      if (!clip.width) continue;
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    const boxes = roots.map((root) => root === composer ? box : root.getBoundingClientRect());
    return {
      left: Math.min(...boxes.map((rect) => rect.left)),
      right: Math.max(...boxes.map((rect) => rect.right)),
      width: Math.max(...boxes.map((rect) => rect.width)),
      leftLimit: left,
      rightLimit: right
    };
  }

  function composerFits(box) {
    return box.rightLimit > box.leftLimit && box.width > 0 &&
      box.left >= box.leftLimit - EDGE_TOLERANCE && box.right <= box.rightLimit + EDGE_TOLERANCE;
  }

  function fitComposerWidth(composer, pane, roots, panels, previousWidth) {
    const measure = () => measureComposer(composer, pane, roots, panels);
    const preferNativeIfClear = (expandedWidth) => {
      if (previousWidth !== undefined || composerControlsAreClear(composer)) return;
      setComposerWidth(roots, null);
      // An obstruction that remains at the native width cannot be fixed here.
      if (!composerFits(measure()) || !composerControlsAreClear(composer)) setComposerWidth(roots, expandedWidth);
    };
    const preferredWidth = previousWidth ?? '';
    setComposerWidth(roots, preferredWidth);
    const wide = measure();
    if (composerFits(wide)) {
      preferNativeIfClear(preferredWidth);
      return;
    }
    setComposerWidth(roots, null);
    if (!CSS.supports('width: attr(data-chatgpt-toc-composer-width px)')) return;
    const native = measure();
    if (!composerFits(native) || wide.width <= native.width) return;
    // Infer how each edge moves with width, then validate the actual result.
    let fraction = 1;
    const leftOverflow = wide.leftLimit - wide.left;
    const rightOverflow = wide.right - wide.rightLimit;
    if (leftOverflow > EDGE_TOLERANCE) {
      const movement = native.left - wide.left;
      if (movement <= 0) return;
      fraction = Math.min(fraction, 1 - leftOverflow / movement);
    }
    if (rightOverflow > EDGE_TOLERANCE) {
      const movement = wide.right - native.right;
      if (movement <= 0) return;
      fraction = Math.min(fraction, 1 - rightOverflow / movement);
    }
    const cap = Math.floor(native.width + fraction * (wide.width - native.width));
    if (cap < native.width - EDGE_TOLERANCE) return;
    const limitedWidth = String(cap);
    setComposerWidth(roots, limitedWidth);
    if (composerFits(measure())) preferNativeIfClear(limitedWidth);
    else setComposerWidth(roots, null);
  }

  function findComposerModal() {
    const focused = document.activeElement;
    const nativeModal = focused?.closest(NATIVE_MODAL) ?? [...document.querySelectorAll(NATIVE_MODAL)].at(-1);
    // Some popup menus lock the background through CSS without an ARIA modal dialog.
    const selector = getComputedStyle(document.body).pointerEvents === 'none' ? `${ARIA_MODAL},${LOCKING_POPUP}` : ARIA_MODAL;
    const modals = [...document.querySelectorAll(selector)].filter((element) => {
      if ((nativeModal && !nativeModal.contains(element)) || element.closest('[hidden],[aria-hidden="true"]') ||
          !element.getClientRects().length) return false;
      const style = getComputedStyle(element);
      return style.visibility === 'visible' && (element.matches(ARIA_MODAL) || style.pointerEvents !== 'none');
    });
    const focusedModal = focused?.closest(selector);
    return (modals.includes(focusedModal) ? focusedModal : modals.at(-1)) || nativeModal;
  }

  const sidebarMethods = {
    createSidebar() {
      this.sidebar = document.createElement('aside');
      this.sidebar.id = 'chatgpt-toc-sidebar';
      this.sidebar.hidden = true;
      this.sidebar.setAttribute('aria-labelledby', 'chatgpt-toc-title');
      const extensionVersion = globalThis.chrome?.runtime?.getManifest?.().version;
      if (extensionVersion) this.sidebar.dataset.tocVersion = extensionVersion;

      const header = document.createElement('div');
      header.className = 'toc-header';
      const title = document.createElement('h2');
      title.id = 'chatgpt-toc-title';
      title.className = 'toc-title';
      title.textContent = 'Prompt Outline Navigator';
      title.title = title.textContent;
      this.pinButton = document.createElement('button');
      this.pinButton.type = 'button';
      this.pinButton.className = 'toc-pin';
      this.pinButton.setAttribute('aria-controls', this.sidebar.id);
      this.pinButton.addEventListener('click', () => this.setSidebarVisible(!this.sidebarPreferenceVisible));

      this.tocContent = document.createElement('nav');
      this.tocContent.id = 'chatgpt-toc-content';
      this.tocContent.className = 'toc-content';
      this.tocContent.setAttribute('aria-label', 'Table of contents navigation');
      this.tocContent.addEventListener('click', (event) => this.handleTocClick(event));
      this.tocContent.addEventListener('keydown', (event) => {
        if ((event.key === 'Enter' || event.key === ' ') &&
            event.target.matches('.toc-item, .toc-group-header')) {
          event.preventDefault();
          this.handleTocClick(event);
        }
      });

      header.append(title, this.pinButton);
      this.sidebar.append(header, this.tocContent);
      document.body.append(this.sidebar);
      this.sidebarTop = 0;
      this.sidebarPositionPath = globalThis.location?.pathname || '';
      this.setupSidebarDragging(header, title);
      this.setupSidebarResizing();
      this.setupSidebarHover();
      this.showStatus('No table of contents items', 'toc-empty');
    },

    setSidebarTop(top) {
      const maximum = Math.max(0, window.innerHeight - 120);
      this.sidebarTop = Math.max(0, Math.min(maximum, top));
      const value = `${this.sidebarTop}px`;
      if (this.sidebar.style.getPropertyValue('--chatgpt-toc-top-offset') !== value) {
        this.sidebar.style.setProperty('--chatgpt-toc-top-offset', value);
        this.scheduleComposerLayout();
      }
    },

    resetSidebarPosition() {
      this.cancelSidebarDrag?.();
      this.setSidebarTop(0);
    },

    setupSidebarDragging(header, title) {
      let drag = null;
      header.title = 'Drag to move temporarily. Double-click to reset vertical position.';
      title.tabIndex = 0;
      title.setAttribute('aria-description', 'Drag or use Up and Down to move. Home returns to the top.');
      const finish = (cancel = false) => {
        if (!drag) return;
        const previous = drag;
        drag = null;
        header.classList.remove('is-dragging');
        if (cancel) this.setSidebarTop(previous.top);
        if (header.hasPointerCapture(previous.id)) header.releasePointerCapture(previous.id);
      };
      this.cancelSidebarDrag = () => finish(true);
      header.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !event.isPrimary || event.target.closest('button')) return;
        event.preventDefault();
        title.focus({ preventScroll: true });
        drag = { id: event.pointerId, y: event.clientY, top: this.sidebarTop };
        header.setPointerCapture(event.pointerId);
        header.classList.add('is-dragging');
      });
      header.addEventListener('pointermove', (event) => {
        if (drag?.id !== event.pointerId) return;
        this.setSidebarTop(drag.top + event.clientY - drag.y);
      });
      header.addEventListener('pointerup', (event) => {
        if (drag?.id === event.pointerId) finish();
      });
      header.addEventListener('pointercancel', (event) => {
        if (drag?.id === event.pointerId) finish(true);
      });
      header.addEventListener('lostpointercapture', () => finish());
      window.addEventListener('blur', this.cancelSidebarDrag);
      window.addEventListener('resize', () => {
        finish();
        this.setSidebarTop(this.sidebarTop);
      }, { passive: true });
      header.addEventListener('dblclick', (event) => {
        if (event.target.closest('button')) return;
        this.resetSidebarPosition();
      });
      title.addEventListener('keydown', (event) => {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'Escape') finish(true);
        else if (event.key === 'Home') this.resetSidebarPosition();
        else this.setSidebarTop(this.sidebarTop + (event.key === 'ArrowDown' ? 10 : -10));
      });
    },

    async loadSidebarWidth() {
      try {
        const saved = await globalThis.chrome?.storage?.local?.get(SIDEBAR_WIDTH_KEY);
        const width = saved?.[SIDEBAR_WIDTH_KEY];
        return typeof width === 'number' && Number.isFinite(width) ? Math.max(160, Math.min(600, width)) : 200;
      } catch {
        return 200;
      }
    },

    setSidebarWidth(width, persist = false) {
      this.sidebarWidth = Math.max(160, Math.min(600, width));
      const applied = Math.min(this.sidebarWidth, Math.max(80, window.innerWidth - 80));
      const value = `${applied}px`;
      if (document.documentElement.style.getPropertyValue('--chatgpt-toc-width') !== value) {
        document.documentElement.style.setProperty('--chatgpt-toc-width', value);
        this.scheduleComposerLayout();
      }
      this.resizeHandle.setAttribute('aria-valuenow', String(applied));
      this.resizeHandle.setAttribute('aria-valuemin', String(Math.min(160, applied)));
      this.resizeHandle.setAttribute('aria-valuemax', String(Math.min(600, Math.max(80, window.innerWidth - 80))));
      if (persist) {
        try {
          Promise.resolve(globalThis.chrome?.storage?.local?.set({ [SIDEBAR_WIDTH_KEY]: this.sidebarWidth })).catch(() => {});
        } catch { /* Storage may be unavailable after an extension reload. */ }
      }
    },

    setupSidebarResizing() {
      const handle = document.createElement('div');
      handle.className = 'toc-resize-handle';
      handle.tabIndex = 0;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute('aria-label', 'Resize table of contents');
      handle.setAttribute('aria-valuemin', '160');
      handle.setAttribute('aria-valuemax', '600');
      handle.title = 'Drag to resize. Double-click to reset width.';
      this.resizeHandle = handle;
      this.sidebar.append(handle);
      this.sidebarWidth = 200;
      let drag = null;
      const finish = (cancel = false) => {
        if (!drag) return;
        const previous = drag;
        drag = null;
        document.body.classList.remove('chatgpt-toc-resizing');
        this.setSidebarWidth(cancel ? previous.width : this.sidebarWidth, !cancel && this.sidebarWidth !== previous.width);
        if (handle.hasPointerCapture(previous.id)) handle.releasePointerCapture(previous.id);
        if (this.sidebarHoverVisible && !this.sidebar.matches(':hover')) this.setSidebarHoverVisible(false);
      };
      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        drag = { id: event.pointerId, x: event.clientX, width: this.sidebarWidth };
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('chatgpt-toc-resizing');
      });
      handle.addEventListener('pointermove', (event) => {
        if (drag?.id === event.pointerId) this.setSidebarWidth(drag.width + drag.x - event.clientX);
      });
      handle.addEventListener('pointerup', (event) => { if (drag?.id === event.pointerId) finish(); });
      handle.addEventListener('pointercancel', (event) => { if (drag?.id === event.pointerId) finish(true); });
      handle.addEventListener('lostpointercapture', () => finish());
      window.addEventListener('blur', () => finish(true));
      window.addEventListener('resize', () => { finish(); this.setSidebarWidth(this.sidebarWidth); }, { passive: true });
      handle.addEventListener('dblclick', () => this.setSidebarWidth(200, true));
      handle.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'Escape') finish(true);
        else if (event.key === 'Enter') this.setSidebarVisible(false);
        else this.setSidebarWidth(this.sidebarWidth + (event.key === 'ArrowLeft' ? 10 : -10), true);
      });
    },

    setSidebarHoverVisible(visible) {
      clearTimeout(this.sidebarHoverTimer);
      this.sidebarHoverVisible = Boolean(visible) && !this.sidebarPreferenceVisible;
      this.updateSidebarAvailability();
    },

    setupSidebarHover() {
      const edge = document.createElement('div');
      edge.id = 'chatgpt-toc-hover-edge';
      edge.hidden = true;
      edge.setAttribute('aria-hidden', 'true');
      document.body.append(edge);
      this.hoverEdge = edge;
      edge.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'touch') this.setSidebarHoverVisible(true);
      });
      const leave = (event) => {
        if (this.sidebar.contains(event.relatedTarget) || edge.contains(event.relatedTarget)) return;
        clearTimeout(this.sidebarHoverTimer);
        this.sidebarHoverTimer = setTimeout(() => {
          if (!document.body.classList.contains('chatgpt-toc-resizing')) this.setSidebarHoverVisible(false);
        }, 180);
      };
      edge.addEventListener('pointerleave', leave);
      this.sidebar.addEventListener('pointerenter', () => clearTimeout(this.sidebarHoverTimer));
      this.sidebar.addEventListener('pointerleave', leave);
      this.sidebar.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && this.sidebarHoverVisible) this.setSidebarHoverVisible(false);
      });
      window.addEventListener('blur', () => this.setSidebarHoverVisible(false));
    },

    async loadSidebarVisibility() {
      const storage = globalThis.chrome?.storage?.local;
      if (!storage?.get) return true;
      try {
        const saved = await storage.get(SIDEBAR_VISIBILITY_KEY);
        return saved?.[SIDEBAR_VISIBILITY_KEY] !== false;
      } catch {
        return true;
      }
    },

    saveSidebarVisibility(visible) {
      const storage = globalThis.chrome?.storage?.local;
      if (!storage?.set) return;
      try {
        return Promise.resolve(storage.set({ [SIDEBAR_VISIBILITY_KEY]: Boolean(visible) })).catch(() => {});
      } catch {
        return undefined;
      }
    },

    setSidebarVisible(visible, options = {}) {
      clearTimeout(this.sidebarHoverTimer);
      this.sidebarHoverVisible = !visible && this.sidebar.matches(':hover');
      this.sidebarPreferenceVisible = Boolean(visible);
      this.updateSidebarAvailability();
      if (options.persist !== false) this.saveSidebarVisibility(visible);
      if (this.isVisible && options.focus !== false) this.pinButton.focus();
    },

    updateSidebarAvailability() {
      const pathname = globalThis.location?.pathname || '';
      if (this.sidebarPositionPath !== pathname) {
        this.sidebarPositionPath = pathname;
        this.resetSidebarPosition();
        this.sidebarHoverVisible = false;
        this.scheduleComposerLayout();
      }
      const kind = this.sourcePath === pathname ? this.source?.kind : null;
      // Keep scoped conversation/composer styles active even when an editor
      // becomes the TOC source or the conversation DOM is temporarily absent.
      document.body.classList.toggle('chatgpt-toc-wide', true);
      // Width changes belong to Gemini's regular chat pane, not notebooks or
      // immersive editors. Keep them independent of the outline's visibility.
      document.body.classList.toggle('chatgpt-toc-gemini-wide',
        globalThis.location?.hostname === 'gemini.google.com' && /^\/app(?:\/|$)/.test(pathname));
      // Hover previews overlay the page; only the saved open state reserves width.
      const pinned = this.sidebarPreferenceVisible;
      const visible = pinned || Boolean(this.sidebarHoverVisible);
      const state = `${pinned}:${visible}:${kind || 'none'}`;
      if (this.sidebarAvailabilityState === state) return;
      this.sidebarAvailabilityState = state;
      this.isVisible = visible;
      this.sidebar.hidden = false;
      this.sidebar.classList.toggle('is-open', visible);
      this.sidebar.setAttribute('aria-hidden', String(!visible));
      this.sidebar.inert = !visible;
      if (!visible && this.sidebar.contains(document.activeElement)) document.activeElement.blur();
      const pinLabel = pinned ? 'Unpin table of contents' : 'Pin table of contents';
      this.pinButton.setAttribute('aria-label', pinLabel);
      this.pinButton.setAttribute('aria-pressed', String(pinned));
      this.pinButton.title = pinLabel;
      this.pinButton.replaceChildren(createPinIcon(pinned));
      this.hoverEdge.hidden = pinned;
      document.body.classList.toggle('chatgpt-toc-open', pinned);
      document.body.classList.toggle('chatgpt-toc-conversation', kind === 'conversation');
      this.scheduleComposerLayout();
    },

    isComposerLayoutMutation(element, attribute, nodes = []) {
      if (globalThis.location?.hostname === 'gemini.google.com') return false;
      const composer = element.closest(SELECTORS.composer);
      if (!attribute) {
        if (composer) return nodes.some((node) => elementMatchesOrContains(node, `${COMPOSER_CONTROL},${POPUP}`));
        return !this.thread?.contains(element) || nodes.some((node) => elementMatchesOrContains(node, COMPOSER_LAYERS));
      }
      if (COMPOSER_PLACEMENT_ATTRIBUTES.has(attribute)) return true;
      if (!LAYOUT_ATTRIBUTES.has(attribute)) return false;
      if (element.matches(COMPOSER_LAYERS)) return true;
      if (composer && composer !== element) {
        return attribute !== 'class' && Boolean(element.closest(COMPOSER_CONTROL));
      }
      if (this.composerObservedElements) {
        for (const observed of this.composerObservedElements) if (element.contains(observed)) return true;
      }
      return !this.thread?.contains(element) && ['fixed', 'absolute'].includes(element.style.position);
    },

    observeComposerLayout() {
      if (globalThis.location?.hostname === 'gemini.google.com') return;
      const schedule = () => this.scheduleComposerLayout();
      this.composerResizeObserver = new ResizeObserver(schedule);
      window.visualViewport?.addEventListener('resize', schedule, { passive: true });
      window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
      document.addEventListener('toggle', ({ target }) => {
        if (target instanceof Element && target.matches('dialog,[popover]')) schedule();
      }, true);
      document.addEventListener('scroll', ({ target }) => {
        if (target === document || (target instanceof Element && !this.sidebar.contains(target) &&
            (target.matches(SIDE_PANEL) || this.composerElements?.some((composer) => target.contains(composer))))) schedule();
      }, { capture: true, passive: true });
      for (const type of ['transitionend', 'transitioncancel', 'animationend', 'animationcancel']) {
        document.addEventListener(type, ({ target }) => {
          if (target instanceof Element && !this.sidebar.contains(target) &&
              this.isComposerLayoutMutation(target, 'style')) schedule();
        }, true);
      }
    },

    scheduleComposerLayout() {
      if (globalThis.location?.hostname === 'gemini.google.com' || this.composerLayoutFrame != null) return;
      this.composerLayoutFrame = requestAnimationFrame(() => {
        this.composerLayoutFrame = null;
        this.refreshComposerWidthRoots();
      });
    },

    refreshComposerWidthRoots() {
      const modal = findComposerModal();
      const pathname = location.pathname;
      const priorLayouts = this.composerLayoutPath === pathname ? this.validatedComposerLayouts : null;
      const validatedLayouts = new Map();
      const composers = [...document.querySelectorAll(SELECTORS.composer)].flatMap((composer) => {
        if (composer.closest('[hidden],nav,#chatgpt-toc-sidebar') || !composer.getBoundingClientRect().width ||
            getComputedStyle(composer).visibility !== 'visible') return [];
        const blocked = modal ? !modal.contains(composer) : Boolean(composer.closest('[inert]'));
        if (!blocked && composer.closest('[aria-hidden="true"],[inert]')) return [];
        return [{ composer, blocked }];
      });
      this.composerElements = composers.map(({ composer }) => composer);
      const roots = new Set();
      const panels = [...document.querySelectorAll(SIDE_PANEL)].filter((panel) => !panel.closest(TOC_HOVER_LAYER));
      const observed = new Set(panels);
      const groups = [];
      for (const { composer, blocked } of composers) {
        const parent = composer.parentElement;
        const pane = parent.closest(COMPOSER_PANE);
        observed.add(composer);
        if (!pane) continue;
        observed.add(pane);
        const group = [composer];
        // Lift all nested content caps within this pane, independently of the
        // current route, composer placement, or generated utility class names.
        for (let element = parent; element !== pane; element = element.parentElement) {
          if (this.composerElements.some((other) => other !== composer && element.contains(other))) break;
          const style = getComputedStyle(element);
          if (style.display !== 'contents' && style.maxWidth !== 'none' && style.maxWidth !== '100%' &&
              element.getBoundingClientRect().width > 0) group.push(element);
        }
        const previous = priorLayouts?.get(composer);
        // Keep only widths validated before the background became unavailable.
        // Still measure its current bounds so resizing and side panels can reduce the width.
        if (blocked && (!previous || previous.parent !== parent || previous.pane !== pane ||
            previous.group.length !== group.length || group.some((element, index) => element !== previous.group[index]))) continue;
        group.forEach((element) => roots.add(element));
        groups.push({ composer, parent, pane, group, previous: blocked ? previous : null });
      }
      this.composerWidthRoots?.forEach((element) => {
        if (!roots.has(element)) element.removeAttribute(COMPOSER_WIDTH_ATTRIBUTE);
      });
      for (const { composer, parent, pane, group, previous } of groups) {
        fitComposerWidth(composer, pane, group, panels, previous?.width);
        const width = composer.getAttribute(COMPOSER_WIDTH_ATTRIBUTE);
        if (previous || width !== null) validatedLayouts.set(composer, previous || { parent, pane, group, width });
      }
      this.composerObservedElements?.forEach((element) => {
        if (!observed.has(element)) this.composerResizeObserver?.unobserve(element);
      });
      observed.forEach((element) => {
        if (!this.composerObservedElements?.has(element)) this.composerResizeObserver?.observe(element);
      });
      this.composerObservedElements = observed;
      this.composerWidthRoots = roots;
      this.composerLayoutPath = pathname;
      this.validatedComposerLayouts = validatedLayouts;
    },

    captureTocScrollState() {
      if (!this.tocContent) return null;
      return {
        scrollTop: this.tocContent.scrollTop,
        followTail: isTocScrolledToEnd(
          this.tocContent.scrollTop,
          this.tocContent.scrollHeight,
          this.tocContent.clientHeight
        )
      };
    },

    restoreTocScrollState(state) {
      if (!state || !this.tocContent) return;
      if (state.followTail) {
        this.tocContent.scrollTop = this.tocContent.scrollHeight;
        return;
      }
      this.tocContent.scrollTop = state.scrollTop;
      this.preserveTocScrollOnActiveUpdate = true;
    },

    refreshAppRoot(thread) {
      const main = thread?.closest('main,[role="main"]') ||
        document.querySelector('[role="main"]') ||
        document.querySelector(SELECTORS.main);
      if (!main) {
        if (this.appRoot?.isConnected === false) this.appRoot = null;
        return;
      }
      let candidate = main;
      while (candidate.parentElement && candidate.parentElement !== document.body) candidate = candidate.parentElement;
      if (candidate === this.sidebar) return;
      if (this.appRoot && this.appRoot !== candidate) this.appRoot.classList.remove('chatgpt-toc-app-root');
      this.appRoot = candidate;
      if (!this.appRoot.classList.contains('chatgpt-toc-app-root')) this.appRoot.classList.add('chatgpt-toc-app-root');
    },

    observeTheme() {
      const sync = () => {
        const root = document.documentElement;
        const dark = resolveDarkTheme(
          `${root.className} ${document.body.className}`,
          getComputedStyle(root).colorScheme === 'normal' ? getComputedStyle(document.body).colorScheme : getComputedStyle(root).colorScheme,
          window.matchMedia?.('(prefers-color-scheme: dark)').matches
        );
        this.sidebar.classList.toggle('dark-mode', dark);
      };
      sync();
      this.themeObserver = new MutationObserver(sync);
      this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
      this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
      window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', sync);
    }
  };

  globalThis.TOCNavigator = globalThis.TOCNavigator || {};
  globalThis.TOCNavigator.sidebarMethods = sidebarMethods;
  if (typeof module !== 'undefined' && module.exports) module.exports = sidebarMethods;
})();
