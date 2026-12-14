import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..");
const browserScript = await readFile(path.join(repositoryRoot, "js", "academic.js"), "utf8");
const articleIndex = JSON.parse(
  await readFile(path.join(repositoryRoot, "data", "articles.json"), "utf8"),
);
const latestDomainTheoryPath = articleIndex.sections["domain-theory"][0].path;
const latestAi4MathPath = articleIndex.sections.ai4math[0].path;
const latestNotesPath = articleIndex.sections.notes[0].path;

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  add(value) {
    this.values.add(value);
  }

  contains(value) {
    return this.values.has(value);
  }
}

class FakeNode {
  constructor(tagName = "") {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.classList = new FakeClassList();
    this.href = "";
    this.textContent = "";
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = nodes.flatMap((node) => (
      node instanceof FakeFragment ? node.children : [node]
    ));
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }
}

class FakeFragment extends FakeNode {}

async function executeNavigation({ articleSection = "ai4math", articlePath = null, landingSection = null, pathname }) {
  const sectionLinks = [
    Object.assign(new FakeNode("a"), { dataset: { latestSection: "domain-theory" } }),
    Object.assign(new FakeNode("a"), { dataset: { latestSection: "ai4math" } }),
    Object.assign(new FakeNode("a"), { dataset: { latestSection: "notes" } }),
  ];
  const articleNavigation = Object.assign(new FakeNode("nav"), {
    dataset: { articleSection, ...(articlePath ? { articlePath } : {}) },
  });
  const fallback = new FakeNode("a");
  const status = new FakeNode("p");
  const warnings = [];
  const location = {
    pathname,
    replacedWith: null,
    replace(value) {
      this.replacedWith = value;
    },
  };

  const document = {
    body: { dataset: landingSection ? { sectionLanding: landingSection } : {} },
    createDocumentFragment: () => new FakeFragment(),
    createElement: (tagName) => new FakeNode(tagName),
    querySelector(selector) {
      return selector === "[data-latest-status]" ? status : null;
    },
    querySelectorAll(selector) {
      switch (selector) {
        case "[data-current-year]":
        case ".publication-section":
          return [];
        case "[data-latest-section]":
          return sectionLinks;
        case "[data-article-section]":
          return [articleNavigation];
        case "[data-latest-fallback]":
          return [fallback];
        default:
          return [];
      }
    },
  };

  const context = vm.createContext({
    Date,
    Error,
    Intl,
    console: { warn: (...values) => warnings.push(values) },
    document,
    fetch: async () => ({
      ok: true,
      json: async () => articleIndex,
    }),
    window: { location },
  });

  vm.runInContext(browserScript, context, { filename: "js/academic.js" });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  return {
    articleNavigation,
    fallback,
    location,
    sectionLinks,
    status,
    warnings,
  };
}

const aiLanding = await executeNavigation({
  landingSection: "ai4math",
  pathname: "/ai4math/",
});
assert.equal(
  aiLanding.location.replacedWith,
  latestAi4MathPath,
);
assert.equal(latestAi4MathPath, "/ai4math/formalizing-domain-theory-in-the-age-of-ai/");
assert.equal(aiLanding.sectionLinks[1].href, latestAi4MathPath);
assert.equal(aiLanding.fallback.href, latestAi4MathPath);
assert.equal(aiLanding.warnings.length, 0);

const aiPosts = articleIndex.sections.ai4math;
const aiGroups = ["Lean4 (LLM+LEAN)", "Papers"];
assert.equal(aiPosts[0].pinned, true);
const aiEntries = [latestAi4MathPath];
for (const group of aiGroups) {
  const posts = aiPosts.filter((post) => post.group === group);
  assert.ok(posts.length > 0);
  posts.sort((a, b) => b.published.localeCompare(a.published) || a.path.localeCompare(b.path));
  aiEntries.push(group, ...posts.map((post) => post.path));
}
assert.equal(aiEntries.length, aiPosts.length + aiGroups.length);
for (const post of aiPosts) {
  const page = await executeNavigation({ pathname: post.path + "index.html" });
  assert.equal(page.location.replacedWith, null);
  assert.equal(page.sectionLinks[1].href, latestAi4MathPath);
  const items = page.articleNavigation.children;
  assert.deepEqual(items.map((item) => item.tagName === "h3" ? item.textContent : item.href), aiEntries);
  assert.deepEqual(items.filter((item) => item.attributes["aria-current"] === "page").map((item) => item.href), [post.path]);
  assert.equal(page.warnings.length, 0);
}

const domainLanding = await executeNavigation({
  landingSection: "domain-theory",
  pathname: "/domain-theory/",
});
assert.equal(
  domainLanding.location.replacedWith,
  latestDomainTheoryPath,
);
assert.equal(domainLanding.warnings.length, 0);

const domainPosts = articleIndex.sections["domain-theory"];
const solved = domainPosts.filter((post) => post.solved);
assert.equal(latestDomainTheoryPath, "/domain-theory/tribute-2026/");
assert.equal(domainPosts[0].pinned, true);
assert.equal(solved.length, 7);
assert.deepEqual(domainPosts.slice(1, 8), [...solved].sort((a, b) => b.solved.localeCompare(a.solved)));
assert(!articleIndex.sections.ai4math.some(({ path }) => path.includes("weak-hypercontinuity-and-scott-spectra")));
for (const post of domainPosts) {
  const page = await executeNavigation({
    articleSection: "domain-theory",
    pathname: post.path + "index.html",
  });
  const links = page.articleNavigation.children.filter((node) => node.tagName === "a");
  assert.deepEqual(links.map((link) => link.href), domainPosts.map(({ path }) => path));
  assert.deepEqual(links.filter((link) => link.attributes["aria-current"]).map((link) => link.href), [post.path]);
  assert.equal(page.warnings.length, 0);
  for (const [idx, record] of domainPosts.entries()) {
    if (record.solved) assert.equal(links[idx].children[0].dateTime, record.solved);
  }
}

const notesLanding = await executeNavigation({
  articleSection: "notes",
  landingSection: "notes",
  pathname: "/notes/",
});
assert.equal(
  notesLanding.location.replacedWith,
  latestNotesPath,
);
assert.equal(notesLanding.articleNavigation.children.length, articleIndex.sections.notes.length);
assert.equal(notesLanding.sectionLinks[2].href, latestNotesPath);
assert.equal(notesLanding.fallback.href, latestNotesPath);
assert.equal(notesLanding.warnings.length, 0);

const notesArticle = await executeNavigation({
  articleSection: "notes",
  pathname: latestNotesPath,
});
assert.equal(notesArticle.location.replacedWith, null);
assert.equal(notesArticle.articleNavigation.children.length, articleIndex.sections.notes.length);
assert.equal(
  notesArticle.articleNavigation.children[0].attributes["aria-current"],
  "page",
);
assert.equal(notesArticle.warnings.length, 0);

const translatedNotesArticle = await executeNavigation({
  articleSection: "notes",
  articlePath: latestNotesPath,
  pathname: `${latestNotesPath}en.html`,
});
assert.equal(translatedNotesArticle.location.replacedWith, null);
assert.equal(translatedNotesArticle.articleNavigation.children.length, articleIndex.sections.notes.length);
assert.equal(translatedNotesArticle.articleNavigation.children[0].attributes["aria-current"], "page");
assert.equal(translatedNotesArticle.warnings.length, 0);

console.log("Automatic article navigation tests passed");
