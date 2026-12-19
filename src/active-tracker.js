// Scroll-position tracking and active TOC item synchronization.
(() => {
  'use strict';

  const shared = typeof module !== 'undefined' && module.exports
    ? require('./shared.js')
    : globalThis.TOCNavigator;
  const {
    SELECTORS,
    ACTIVE_ROOT_MARGIN,
    getNavigationOffset,
    findActiveTrackingTarget,
    findActiveGroupRange
  } = shared;

  class ActiveTrackerMethods {
    createPositionObserver() {
      if (typeof IntersectionObserver === 'undefined') return null;
      return new IntersectionObserver(() => this.scheduleActiveUpdate(), {
        root: null,
        rootMargin: ACTIVE_ROOT_MARGIN,
        threshold: 0
      });
    }

    observePositionChanges() {
      const invalidate = () => this.invalidateActiveGeometry();
      this.geometryResizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(invalidate);
      window.addEventListener('scroll', ({ target }) => {
        if (target === document || target === window || target === this.activeGeometry?.scroller ||
            target?.contains?.(this.thread)) {
          if (this.manualScrollUntil > performance.now()) this.manualScrollPending = true;
          this.scheduleActiveUpdate();
        } else if (target instanceof Element && this.thread?.contains(target) && !target.closest(SELECTORS.composer)) {
          // An inner scroller can move an outline target relative to the conversation pane.
          this.invalidateActiveGeometry();
        }
      }, { capture: true, passive: true });
      window.addEventListener('resize', invalidate, { passive: true });
      document.fonts?.addEventListener('loadingdone', invalidate);
      for (const type of ['transitionend', 'transitioncancel', 'animationend', 'animationcancel']) {
        document.addEventListener(type, ({ target }) => {
          if (!target.classList?.contains('chatgpt-toc-target-highlight') &&
              (this.thread?.contains(target) || target.contains?.(this.thread))) invalidate();
        }, true);
      }
      this.boundCancelNavigation ||= (event) => this.cancelNavigationOnUserInput(event);
      window.addEventListener('wheel', this.boundCancelNavigation, { capture: true, passive: true });
      window.addEventListener('touchstart', this.boundCancelNavigation, { capture: true, passive: true });
      window.addEventListener('pointerdown', this.boundCancelNavigation, { capture: true, passive: true });
      window.addEventListener('keydown', this.boundCancelNavigation, true);
    }

    invalidateActiveGeometry() {
      this.activeGeometry = null;
      this.scheduleActiveUpdate();
    }

    scheduleActiveUpdate() {
      if (this.activeUpdateFrame !== null) return;
      this.activeUpdateFrame = requestAnimationFrame(() => {
        this.activeUpdateFrame = null;
        try {
          this.updateActiveFromScrollPosition();
        } finally {
          this.manualScrollPending = false;
          this.preserveTocScrollOnActiveUpdate = false;
        }
      });
    }

    isLiveConversationElement(element) {
      return Boolean(element?.isConnected && this.thread?.contains(element));
    }

    getLiveGroupRanges(viewportHeight = null) {
      const ranges = [];
      if (!this.thread?.isConnected) return ranges;
      const measured = new Map();
      const readRect = (element) => {
        if (!element) return null;
        if (!measured.has(element)) measured.set(element, element.getBoundingClientRect());
        return measured.get(element);
      };
      for (const group of this.groups) {
        const assistant = this.isLiveConversationElement(group.assistant) ? group.assistant : null;
        const turn = assistant && (!this.source || this.source.kind === 'conversation')
          ? assistant.closest(SELECTORS.conversationTurn) : null;
        const assistantRect = readRect(turn || assistant);
        const prompt = this.isLiveConversationElement(group.prompt) ? group.prompt : null;
        const promptTurn = prompt?.closest(SELECTORS.conversationTurn);
        const promptRect = readRect(promptTurn || prompt);
        if (assistantRect && assistantRect.bottom > assistantRect.top) {
          ranges.push({
            group,
            assistant,
            top: promptRect ? Math.min(promptRect.top, assistantRect.top) : assistantRect.top,
            bottom: Math.max(promptRect?.bottom ?? assistantRect.bottom, assistantRect.bottom)
          });
        } else if (promptRect && promptRect.bottom > promptRect.top &&
            (viewportHeight === null || (promptRect.bottom >= 0 && promptRect.top <= viewportHeight))) {
          ranges.push({ group, assistant: null, top: promptRect.top, bottom: promptRect.bottom });
        }
      }
      return ranges;
    }

    observeGeometryElements(scroller) {
      if (!this.geometryResizeObserver) return;
      const next = new Set([this.thread, scroller].filter(Boolean));
      for (const { assistant, prompt } of this.groups) {
        for (const element of [assistant, prompt]) {
          if (this.isLiveConversationElement(element)) {
            next.add(element);
            const turn = element.closest(SELECTORS.conversationTurn);
            if (turn) next.add(turn);
          }
        }
      }
      this.observedGeometryElements?.forEach((element) => {
        if (!next.has(element)) this.geometryResizeObserver.unobserve(element);
      });
      next.forEach((element) => {
        if (!this.observedGeometryElements?.has(element)) this.geometryResizeObserver.observe(element);
      });
      this.observedGeometryElements = next;
    }

    getActiveScrollOffset(scroller) {
      return (scroller?.scrollTop ?? window.scrollY) - shared.getScrollerViewportTop(scroller);
    }

    getActiveGeometry() {
      if (this.activeGeometry && this.activeGeometry.scroller?.isConnected !== false) return this.activeGeometry;
      const scroller = this.getConversationScrollContainer();
      const offset = this.getActiveScrollOffset(scroller);
      const ranges = this.getLiveGroupRanges();
      for (const range of ranges) {
        range.top += offset;
        range.bottom += offset;
      }
      ranges.sort((left, right) => left.top - right.top || left.bottom - right.bottom);
      if (this.readingAnchor) this.restoreReadingAnchor(scroller, ranges);
      this.observeGeometryElements(scroller);
      this.updateEarlierPromptLoader();
      return (this.activeGeometry = { scroller, ranges });
    }

    restoreReadingAnchor(scroller, ranges) {
      const anchor = this.readingAnchor;
      this.readingAnchor = null;
      if (!scroller || anchor.scroller.deref() !== scroller || performance.now() > this.manualScrollUntil ||
          this.pendingNavigationRequestId !== null || scroller.scrollTop !== anchor.scrollTop ||
          scroller.clientHeight !== anchor.viewport || scroller.clientWidth !== anchor.width) return;
      // Only compensate a change entirely above the reading position. If the
      // site, browser or user has already scrolled, leave that position alone.
      const growth = scroller.scrollHeight - anchor.height;
      if (Math.abs(growth) <= 2) {
        this.readingAnchor = anchor;
        return;
      }
      const group = anchor.group.deref();
      const range = ranges.find(candidate => candidate.group === group);
      if (!range) {
        // All visible turns can be remounted in the same update as the
        // prepend. Wait for their existing groups to bind to the new nodes.
        if (group && this.structureSyncRequested) this.readingAnchor = anchor;
        return;
      }
      const shift = range.top - anchor.top;
      if (Math.abs(shift - growth) > 2 || Math.abs(shift) <= 2) return;
      scroller.scrollTo({ top: anchor.scrollTop + shift, behavior: 'instant' });
    }

    getActiveHeadingInRange(range, activationY, offset) {
      range.headingPositions ??= range.group.headings
        .filter((heading) => heading.isConnected && !shared.getWritingBlockDisclosure(heading))
        .map((heading) => ({ target: heading, top: heading.getBoundingClientRect().top + offset }))
        .sort((left, right) => left.top - right.top);
      return findActiveTrackingTarget(range.headingPositions, activationY, true);
    }

    updateActiveFromScrollPosition() {
      if (!this.thread?.isConnected) {
        this.setActive(null, null);
        return;
      }
      if (this.pendingNavigationRequestId !== null && this.activeGroup) {
        this.setActive(this.activeHeading, this.activeGroup);
        return;
      }
      const { scroller, ranges } = this.getActiveGeometry();
      const offset = this.getActiveScrollOffset(scroller);
      const viewportHeight = window.innerHeight;
      const activationY = (scroller?.scrollTop ?? window.scrollY) + getNavigationOffset(viewportHeight);
      const activeRange = findActiveGroupRange(
        ranges,
        activationY,
        Math.max(96, viewportHeight * 0.15),
        { top: offset, bottom: offset + viewportHeight }
      );
      if (this.manualScrollPending && scroller && activeRange?.group.key && this.manualScrollUntil > performance.now()) {
        this.readingAnchor = {
          scroller: new WeakRef(scroller), group: new WeakRef(activeRange.group), top: activeRange.top,
          scrollTop: scroller.scrollTop, height: scroller.scrollHeight,
          viewport: scroller.clientHeight, width: scroller.clientWidth
        };
      }
      if (activeRange) {
        const heading = this.getActiveHeadingInRange(activeRange, activationY, offset);
        this.setActive(heading, activeRange.group);
        return;
      }

      if (this.activeGroup) {
        this.setActive(this.activeHeading, this.activeGroup);
        return;
      }

      this.setActive(null, this.groups[0] || null);
    }

    setActive(heading, group) {
      const item = this.headingToTocItem.get(heading);
      const sameSelection = this.activeHeading === heading && this.activeGroup === group;
      const headingStateMatches = !heading || item?.classList.contains('active');
      const groupStateMatches = !group || group.header.classList.contains('active');
      const fallbackStateMatches = !group
        || group.header.classList.contains('active-fallback') === !item;
      if (sameSelection && headingStateMatches && groupStateMatches && fallbackStateMatches) return;
      this.headingToTocItem.get(this.activeHeading)?.classList.remove('active');
      this.activeGroup?.header.classList.remove('active', 'active-fallback');
      this.activeHeading = heading;
      this.activeGroup = group;
      item?.classList.add('active');
      if (group) {
        group.header.classList.add('active');
        group.header.classList.toggle('active-fallback', !item);
      }
      const visibleItem = item && !item.hidden && !group?.content.hidden ? item : group?.header;
      if (!this.preserveTocScrollOnActiveUpdate) this.ensureTocItemVisible(visibleItem);
    }

    ensureTocItemVisible(item) {
      if (!item || !this.isVisible) return;
      const containerRect = this.tocContent.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const margin = 12;
      if (itemRect.top < containerRect.top + margin) {
        this.tocContent.scrollTop -= containerRect.top + margin - itemRect.top;
      } else if (itemRect.bottom > containerRect.bottom - margin) {
        this.tocContent.scrollTop += itemRect.bottom - containerRect.bottom + margin;
      }
    }
  }

  const activeTrackerMethods = Object.getOwnPropertyDescriptors(ActiveTrackerMethods.prototype);
  delete activeTrackerMethods.constructor;
  globalThis.TOCNavigator = globalThis.TOCNavigator || {};
  globalThis.TOCNavigator.activeTrackerMethods = activeTrackerMethods;
  if (typeof module !== 'undefined' && module.exports) module.exports = activeTrackerMethods;
})();
