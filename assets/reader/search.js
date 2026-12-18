(() => {
  "use strict";

  const data = window.bookData;
  const indexUrl = new URL("search-index.js", document.currentScript.src);
  const dialog = document.getElementById("searchDialog");
  const input = document.getElementById("searchInput");
  const results = document.getElementById("searchResults");
  const status = document.getElementById("searchStatus");
  const trigger = document.getElementById("searchButton");
  const batchSize = 30;
  const hint = "输入关键词，搜索全书正文。";

  // Keep offsets in the original text so highlighted snippets retain the book's spelling.
  function fold(part) {
    return part.normalize("NFKC").toLowerCase().replace(/ß/g, "ss").replace(/ς/g, "σ").replace(/\s+/gu, "");
  }

  function makeIndex(text) {
    const offsets = [];
    const normalized = [];
    for (const unit of text.matchAll(/[\s\S]\p{M}*/gu)) {
      const part = fold(unit[0]);
      normalized.push(part);
      for (let i = 0; i < part.length; i++) offsets.push(unit.index);
    }
    return {value: normalized.join(""), starts: Uint32Array.from(offsets)};
  }

  let searchText;
  let loadingText = false;
  let pendingSubmit = null;
  let searchIndex;
  let lastQuery;
  let hits = [];
  let shown = 0;
  let timer;
  let more;
  const headings = Array.from({length: data.parts.at(-1).end}, () => []);
  for (const entry of data.toc) headings[entry.page - 1].push(entry);
  const inheritedTitles = [];
  for (const part of data.parts) {
    let recent = part.title;
    for (let i = part.start - 1; i < part.end; i++) {
      inheritedTitles[i] = recent;
      if (headings[i].length) recent = headings[i][headings[i].length - 1].title;
    }
  }

  function loadText() {
    if (searchText) {
      search();
      return;
    }
    if (loadingText) return;
    loadingText = true;
    status.textContent = "正在加载搜索索引…";
    results.replaceChildren();
    const script = document.createElement("script");
    script.src = indexUrl;
    function finish() {
      script.remove();
      loadingText = false;
      const submitted = pendingSubmit;
      pendingSubmit = null;
      const text = window.bookSearchText;
      if (Array.isArray(text) && text.length === headings.length) searchText = text;
      if (!dialog.open) return;
      if (searchText) {
        search();
        if (submitted === input.value) results.querySelector(".search-result")?.click();
        return;
      }
      status.textContent = "搜索索引加载失败。";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "search-more";
      retry.textContent = "重新加载";
      retry.addEventListener("click", () => {
        input.focus();
        loadText();
      });
      results.replaceChildren(retry);
    }
    script.onload = script.onerror = finish;
    document.head.append(script);
  }

  function resultTitle(index, text, keyword, offset) {
    let current = inheritedTitles[index];
    for (const entry of headings[index]) {
      const heading = fold(entry.title);
      if (heading.includes(keyword)) return entry.title;
      const at = text.indexOf(heading);
      if ((at >= 0 && at <= offset) || entry.y <= 12) current = entry.title;
    }
    return current;
  }

  function span(className, value) {
    const element = document.createElement("span");
    element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function resultButton(hit, keyword) {
    const i = hit.index;
    const indexed = searchIndex[i];
    const raw = searchText[i];
    const start = indexed.starts[hit.offset];
    const last = indexed.starts[hit.offset + keyword.length - 1];
    let end = last + (raw.codePointAt(last) > 0xffff ? 2 : 1);
    while (end < raw.length && /^\p{M}$/u.test(String.fromCodePoint(raw.codePointAt(end)))) {
      end += raw.codePointAt(end) > 0xffff ? 2 : 1;
    }
    const before = Array.from(raw.slice(0, start));
    const after = Array.from(raw.slice(end));
    const snippet = span("result-snippet");
    const mark = document.createElement("mark");
    mark.textContent = raw.slice(start, end);
    snippet.append(
      (before.length > 22 ? "…" : "") + before.slice(-22).join(""),
      mark,
      after.slice(0, 56).join("") + (after.length > 56 ? "…" : "")
    );
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-result";
    button.append(
      span("result-title", resultTitle(i, indexed.value, keyword, hit.offset)),
      snippet
    );
    button.addEventListener("click", () => {
      const query = input.value;
      dialog.close();
      window.openSearchHit(i + 1, query);
    });
    return button;
  }

  function appendBatch(keyword, focusNext = false) {
    if (more) more.remove();
    more = null;
    const fragment = document.createDocumentFragment();
    const limit = Math.min(shown + batchSize, hits.length);
    let firstAdded;
    for (; shown < limit; shown++) {
      const button = resultButton(hits[shown], keyword);
      if (!firstAdded) firstAdded = button;
      fragment.append(button);
    }
    results.append(fragment);
    if (shown < hits.length) {
      more = document.createElement("button");
      more.type = "button";
      more.className = "search-more";
      more.textContent = "显示更多结果（还有 " + (hits.length - shown) + " 条）";
      more.addEventListener("click", () => appendBatch(keyword, true));
      results.append(more);
    }
    if (focusNext && firstAdded) firstAdded.focus();
  }

  function search() {
    clearTimeout(timer);
    if (!searchText || !dialog.open) return;
    const keyword = fold(input.value);
    if (keyword === lastQuery) return;
    lastQuery = keyword;
    results.replaceChildren();
    results.scrollTop = 0;
    more = null;
    shown = 0;
    hits = [];
    if (!keyword) {
      status.textContent = hint;
      return;
    }
    if (!searchIndex) searchIndex = searchText.map(makeIndex);
    for (let index = 0; index < searchIndex.length; index++) {
      const offset = searchIndex[index].value.indexOf(keyword);
      if (offset !== -1) hits.push({index, offset});
    }
    status.textContent = hits.length ? "共找到 " + hits.length + " 条结果。" : "没有找到匹配内容。";
    appendBatch(keyword);
  }

  function open() {
    if (!dialog.open) {
      pendingSubmit = null;
      dialog.showModal();
    }
    input.focus();
    input.select();
    loadText();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(search, 90);
  }

  trigger.addEventListener("click", open);
  document.getElementById("closeSearch").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (!dialog.open) {
      clearTimeout(timer);
      pendingSubmit = null;
    }
  });
  input.addEventListener("input", event => {
    if (!event.isComposing) schedule();
  });
  input.addEventListener("compositionstart", () => clearTimeout(timer));
  input.addEventListener("compositionend", schedule);
  input.addEventListener("search", schedule);
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      open();
    }
  });
  dialog.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
      return;
    }
    if (event.target === input && event.key === "Enter") {
      event.preventDefault();
      if (searchText) {
        search();
        results.querySelector(".search-result")?.click();
      } else {
        pendingSubmit = input.value;
        loadText();
      }
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.target !== input && !results.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    search();
    const buttons = [...results.querySelectorAll("button")];
    if (!buttons.length) return;
    const position = buttons.indexOf(document.activeElement);
    if (event.key === "ArrowDown") buttons[Math.min(position + 1, buttons.length - 1)].focus();
    else if (position <= 0) input.focus();
    else buttons[position - 1].focus();
  });
})();
