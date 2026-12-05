const home = document.querySelector("#home");
const pages = document.querySelector("#pages");
const homeTitle = document.title;
const feed = document.querySelector("#feed");
const query = document.querySelector("#query");
const sort = document.querySelector("#sort");
const filterButtons = document.querySelectorAll("[data-filter]");
const empty = document.querySelector("#empty");
const feedStatus = document.querySelector("#feed-status");
const announcement = document.querySelector("#notification");
const bookmarks = new Set();

let filter = "All";
let opened = null;
let returnFocus = null;
let returnHash = "";
let activePage = null;
let feedPosition = null;
let nextPublication = 0;

function announce(message) {
  announcement.textContent = message;
}

function renderFeed() {
  const words = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const articles = [...feed.children];
  const ordered = [...articles].sort((first, second) => {
    if (sort.value === "active") {
      const byReplies = Number(second.querySelector("[data-reply-count]").textContent)
        - Number(first.querySelector("[data-reply-count]").textContent);
      if (byReplies !== 0) return byReplies;
    }
    return second.dataset.date.localeCompare(first.dataset.date);
  });
  const focused = document.activeElement;
  if (ordered.some((article, index) => article !== articles[index])) {
    feed.append(...ordered);
    if (feed.contains(focused)) focused.focus({preventScroll: true});
  }
  let visibleCount = 0;
  for (const article of ordered) {
    const { publication, kind, tags } = article.dataset;
    const matchesFilter = filter === "All"
      || kind === filter
      || (filter === "Saved" && bookmarks.has(publication));
    const text = [
      article.querySelector('[data-field="title"]').textContent,
      article.querySelector('[data-field="summary"]').textContent,
      article.querySelector(".publication-author").textContent,
      kind,
      tags,
    ].join(" ").toLowerCase();
    article.hidden = !(matchesFilter && words.every((word) => text.includes(word)));
    if (!article.hidden) visibleCount++;
  }
  empty.hidden = visibleCount > 0;
  feedStatus.textContent = visibleCount === 1 ? "1 publication" : `${visibleCount} publications`;
}

function selectFilter(value) {
  filter = value;
  for (const control of filterButtons) {
    const selected = control.dataset.filter === filter;
    if (control instanceof HTMLButtonElement) {
      control.classList.toggle("active", selected);
      control.setAttribute("aria-pressed", String(selected));
    } else {
      control.classList.toggle("current", selected);
      if (selected) control.setAttribute("aria-current", "true");
      else control.removeAttribute("aria-current");
    }
  }
  renderFeed();
}

function showDialog(dialog) {
  if (dialog === opened) return;
  if (!opened) returnFocus = document.activeElement;
  const previous = opened;
  opened = dialog;
  previous?.close();
  dialog.showModal();
}

function route() {
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDialogElement) {
    showDialog(target);
    return;
  }

  if (opened) {
    const dialog = opened;
    opened = null;
    dialog.close();
    returnFocus?.focus({preventScroll: true});
    returnFocus = null;
    returnHash = "";
  }

  const next = target?.closest("[data-page]") ?? null;
  if (!activePage && next) {
    feedPosition = { element: document.activeElement, top: window.scrollY };
  }
  if (activePage && activePage !== next) activePage.hidden = true;
  home.hidden = Boolean(next);

  if (next) {
    activePage = next;
    next.hidden = false;
    const heading = next.querySelector("h1");
    document.title = heading.textContent + " · DevAtlas";
    if (target !== next) {
      target.scrollIntoView();
      target.querySelector("h2")?.focus({preventScroll: true});
    } else {
      window.scrollTo(0, 0);
      heading.focus({preventScroll: true});
    }
    return;
  }

  const returning = Boolean(activePage);
  activePage = null;
  document.title = homeTitle;
  if (target === home) {
    window.scrollTo(0, 0);
  } else if (returning && feedPosition) {
    const { element, top } = feedPosition;
    if (element instanceof HTMLElement && home.contains(element) && !element.closest("[hidden]")) {
      element.focus({preventScroll: true});
      window.scrollTo(0, top);
    } else {
      const discovery = document.querySelector("#discovery");
      discovery.scrollIntoView();
      discovery.focus({preventScroll: true});
    }
    feedPosition = null;
  }
}

function navigate(hash) {
  if (location.hash !== hash) history.pushState(null, "", hash);
  route();
}

function navigateToDialog(dialog) {
  if (!opened) returnHash = location.hash;
  navigate("#" + dialog.id);
}

function bindNewPublication(values, icon) {
  const slug = `preview-${++nextPublication}`;
  const postId = `post-${slug}`;
  const titleId = `${postId}-title`;
  const card = document.querySelector("#card-template").content.firstElementChild.cloneNode(true);
  const detail = document.querySelector("#detail-template").content.firstElementChild.cloneNode(true);
  const date = new Date().toISOString();
  const field = (root, name) => root.querySelector(`[data-field="${name}"]`);

  card.dataset.publication = slug;
  card.dataset.kind = values.kind;
  card.dataset.date = date;
  card.dataset.tags = values.tags;
  card.classList.remove("project");
  card.classList.add(values.kind.toLowerCase());
  field(card, "icon").querySelector("img").src = `icons/${icon}.svg`;
  field(card, "kind").textContent = values.kind;
  field(card, "title").textContent = values.title;
  field(card, "title").href = `#${postId}`;
  field(card, "summary").textContent = values.summary;
  field(card, "discussion-link").href = "#replies-" + slug;
  const time = card.querySelector("time");
  time.dateTime = date;
  time.textContent = date.slice(0, 10);
  card.querySelector("[data-react]").dataset.react = slug;
  card.querySelector("[data-save]").dataset.save = slug;

  detail.id = postId;
  detail.dataset.post = slug;
  detail.classList.remove("detail-project");
  detail.classList.add("detail-" + values.kind.toLowerCase());
  detail.setAttribute("aria-labelledby", titleId);
  field(detail, "title").id = titleId;
  field(detail, "title").textContent = values.title;
  field(detail, "kind").textContent = values.kind;
  field(detail, "summary").textContent = values.summary;
  field(detail, "date").dateTime = date;
  field(detail, "date").textContent = date.slice(0, 10);
  detail.querySelector("[data-react]").dataset.react = slug;
  detail.querySelector("[data-save]").dataset.save = slug;
  const replies = field(detail, "replies");
  replies.id = "replies-" + slug;
  const repliesTitle = replies.querySelector("h2");
  repliesTitle.id = replies.id + "-title";
  replies.setAttribute("aria-labelledby", repliesTitle.id);
  for (const tag of values.tags.split(",").map((value) => value.trim()).filter(Boolean)) {
    const item = document.createElement("li");
    item.textContent = tag;
    field(detail, "tags").append(item);
  }
  const paragraphs = values.body.split(/\n\s*\n/).map((text) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  });
  field(detail, "body").replaceChildren(...paragraphs);

  const profileItem = document.createElement("li");
  const profileLink = document.createElement("a");
  profileLink.href = `#${postId}`;
  profileLink.textContent = values.title;
  const profileKind = document.createElement("span");
  profileKind.textContent = values.kind;
  const profileSummary = document.createElement("p");
  profileSummary.textContent = values.summary;
  profileItem.append(profileKind, profileLink, profileSummary);
  document.querySelector("#author-you ul").prepend(profileItem);
  feed.prepend(card);
  pages.append(detail);
  return detail;
}

document.addEventListener("click", (event) => {
  const control = event.target.closest("[data-dialog], [data-filter], [data-react], [data-save], a[href^='#']");
  if (!control || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  if (control.dataset.dialog) {
    navigateToDialog(document.getElementById(control.dataset.dialog));
    return;
  }
  if (control.dataset.filter) {
    selectFilter(control.dataset.filter);
    if (activePage && control.getAttribute("href") === "#discovery") {
      event.preventDefault();
      navigate("#discovery");
      document.querySelector("#discovery").scrollIntoView();
    }
    return;
  }
  const linkTarget = control.getAttribute("href");
  if (linkTarget) {
    const target = document.getElementById(linkTarget.slice(1));
    if (target?.id === "main-content") {
      event.preventDefault();
      (activePage?.querySelector("h1") ?? document.querySelector("#discovery")).focus();
    } else if (target instanceof HTMLDialogElement) {
      event.preventDefault();
      navigateToDialog(target);
    } else if (target?.closest("[data-page]") || target === home || (activePage && target?.id === "discovery")) {
      event.preventDefault();
      navigate(linkTarget);
    }
    return;
  }
  if (control.dataset.react) {
    const reacted = control.getAttribute("aria-pressed") !== "true";
    const count = Number(control.querySelector("[data-reaction-count]").textContent) + (reacted ? 1 : -1);
    for (const button of document.querySelectorAll("[data-react]")) {
      if (button.dataset.react !== control.dataset.react) continue;
      button.querySelector("[data-reaction-count]").textContent = count;
      button.setAttribute("aria-pressed", String(reacted));
    }
    announce(reacted ? "Reaction added" : "Reaction removed");
    return;
  }
  const slug = control.dataset.save;
  if (slug) {
    const saved = !bookmarks.has(slug);
    if (saved) bookmarks.add(slug);
    else bookmarks.delete(slug);
    for (const button of document.querySelectorAll("[data-save]")) {
      if (button.dataset.save === slug) button.setAttribute("aria-pressed", String(saved));
    }
    announce(saved ? "Publication bookmarked" : "Bookmark removed");
    if (filter === "Saved" && !saved) {
      renderFeed();
      if (!activePage) document.querySelector('button[data-filter="Saved"]').focus();
    }
  }
});

document.addEventListener("close", (event) => {
  if (event.target !== opened) return;
  const hash = "#" + opened.id;
  opened = null;
  if (location.hash === hash) history.replaceState(null, "", returnHash || "#discovery");
  returnFocus?.focus({preventScroll: true});
  returnFocus = null;
  returnHash = "";
}, true);

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (form.matches("[data-comment]")) {
    event.preventDefault();
    const input = form.elements.comment;
    const text = input.value.trim();
    if (!text) {
      input.setCustomValidity("Enter a comment before posting.");
      input.reportValidity();
      return;
    }
    const comment = document.createElement("li");
    const author = document.createElement("strong");
    const body = document.createElement("p");
    author.textContent = "You";
    body.textContent = text;
    comment.append(author, body);
    form.closest(".conversation").querySelector("[data-comments]").append(comment);
    const page = form.closest("[data-post]");
    const slug = page.dataset.post;
    const article = [...feed.children].find((item) => item.dataset.publication === slug);
    const count = article.querySelector("[data-reply-count]");
    count.textContent = Number(count.textContent) + 1;
    page.querySelector("[data-page-replies]").textContent = count.textContent;
    form.reset();
    renderFeed();
    announce("Comment posted");
  } else if (form.id === "publish-form") {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    const blankField = ["title", "summary", "body"].find((name) => !values[name]);
    if (blankField) {
      const input = form.elements[blankField];
      input.setCustomValidity("Enter text before publishing.");
      input.reportValidity();
      return;
    }
    const detail = bindNewPublication(values, form.elements.kind.selectedOptions[0].dataset.icon);
    form.reset();
    query.value = "";
    sort.value = "recent";
    selectFilter("All");
    navigate("#" + detail.id);
    announce("Publication added to the preview");
  }
});

document.addEventListener("input", (event) => {
  if (event.target.validity?.customError) event.target.setCustomValidity("");
});
query.addEventListener("input", renderFeed);
query.form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (activePage) navigate("#discovery");
  document.querySelector("#discovery").scrollIntoView();
});
sort.addEventListener("change", renderFeed);
document.querySelector("#reset-feed").addEventListener("click", () => {
  query.value = "";
  selectFilter("All");
  query.focus();
});
window.addEventListener("hashchange", route);
renderFeed();
route();
