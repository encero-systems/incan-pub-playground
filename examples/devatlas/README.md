# DevAtlas

DevAtlas is the working name for a developer publishing and discovery prototype in the Incan playground. The preview has a shared feed for projects, articles, discussions, and resources alongside community activity and a labeled sponsored placement.

[Open the published preview](https://encero-systems.github.io/incan-pub-playground/devatlas/).

## Run locally

From this directory, with Incan 0.5.1 and Python 3 available:

```sh
incan run src/main.incn
python3 -m http.server 4187 --bind 127.0.0.1 --directory ../../devatlas
```

Open [the local preview](http://127.0.0.1:4187/). Rebuild after editing an Incan source file. GitHub Pages serves the generated `devatlas/index.html` and its neighboring assets from the repository root. If the default Oven store is read-only, run the build with `INCAN_HOME="$PWD/.incan"`.

## What to try

Filter or search the feed, sort by discussion activity, and open a full-page publication or author profile. The article outline, reply links, and author activity links point to sections within those pages. Bookmark a post and find it under **Saved**, react, add a comment, or publish a sample post. Visit the sponsored project to see its disclosure. Contributions, bookmarks, reactions, and checklist selections persist while you navigate in the same tab and reset on reload. Authors, engagement, events, and the sponsored placement are sample data.

`src/publications.incn` contains the typed content and fixtures. `src/feed_html.incn` renders the feed and composes the full-page layouts from page_views.incn. It follows the Mastering PySpark course's separation of typed content from its HTML target. The browser adapter in [devatlas/app.js](../../devatlas/app.js) handles local interaction and state. The styles and images are served as static assets.

The footer uses the playground's existing monochrome Built with Incan badge from `tools/welcome/static/assets/built-with-incan-mono.png`. The source PNG is copied byte for byte. The browser inverts it for the light footer. Fraunces and Manrope are distributed under their accompanying Open Font Licenses. Icons are from [Lucide](https://github.com/lucide-icons/lucide/tree/03f11e2d6adc319ea21e9a1d5820a99cd3767257), with the license in [devatlas/icons](../../devatlas/icons/). The hero uses original generated artwork. The project detail uses the Incan emblem from the playground’s existing brand assets.
