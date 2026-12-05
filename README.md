# Incan.pub registry website playground

The Incan.pub preview now builds from a pinned registry feed, with the complete catalog and version-specific package pages. [Build and data guide](docs/registry-site.md).

- [DevAtlas developer community prototype](https://encero-systems.github.io/incan-pub-playground/devatlas/) · [Incan source and build guide](examples/devatlas/README.md)
- [CrumbDB homepage · photocopied theme](https://encero-systems.github.io/incan-pub-playground/crumbdb/) · [Incan source and build guide](tools/crumbdb/README.md)
- [.COMIC approved Edition 02](https://encero-systems.github.io/incan-pub-playground/comic/v2/) · [Pinned release style](comic/STYLE-PIN.md)
- [Hosted catalog](https://encero-systems.github.io/incan-pub-playground/catalog/)
- [Hosted homepage](https://encero-systems.github.io/incan-pub-playground/)
- [Incan.io 0.6 website preview, built with Incan](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/obsidian-incan/)
- [Documentation navigation](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/obsidian-incan/docs/index.html)
- [Complete documentation content map](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/obsidian-incan/docs/content-map.html)
- [Media kit](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/obsidian-incan/media.html)
- [HTML design reference](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/obsidian/)
- [Earlier Incan.io mockup](https://encero-systems.github.io/incan-pub-playground/incan-io-directions/real/)

The new website is a release preview, not a claim that Incan 0.6 has shipped. See [the Incan builder and validation guide](tools/welcome/README.md) for implementation ownership and documentation provenance.

The historical design/experiment notes below are retained as context.

# Incan.pub design playground

A public HTML review surface, separate from the production registry website.

[Open the homepage](https://encero-systems.github.io/incan-pub-playground/), [browse the catalog](https://encero-systems.github.io/incan-pub-playground/catalog/) or [the regex package page](https://encero-systems.github.io/incan-pub-playground/packages/crates-io/regex/).

Six packages use the same vertical document layout: memchr, serde, serde_json, regex, tokio and anyhow. Features, dependencies, indexed builds, release history, source attribution and popularity are derived from frozen records; the README contains author-provided upstream documentation. Download graphs keep crates.io context separate from Incan registry pulls.

Build locally with `npm ci --ignore-scripts`, `npm run build`, and `npm run check`, using Incan 0.5.1 and Rust 1.98.0. See [renderer documentation](tools/site/README.md) for sources, checks and the manual-only CI recipe. No nightly collector is enabled.

Earlier explorations remain in the concept galleries and [previous working prototype](previous-prototype.html). The [data contract](package-data-design.md) records provenance and future scoped-edition rules. This preview does not implement direct/native publisher admission, production search, upstream advisory collection or report submission.
