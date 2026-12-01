---
name: data-lineage-visualization
description: Agent 2 - table- and column-level lineage with React Flow from mapping rows. Use when changing lineage traversal, layout, filters, fullscreen or tracing.
---
- Logic is pure in `domain/lineageFlow.ts` (`buildFlow`, `groupEdges`, `visibleColumnMap`, `layoutFlow`); service methods `getCatalog`/`getFlow`; UI in `features/lineage/*`. No layout or tracing code in components.
- Edges are mapping rows only (uploaded mapping files or the sample workbook). Direct vs transformed comes from MAP TYPE (DIRECT/RENAME vs others; blank = unspecified); the transformation text is the remark verbatim. Procedures on an arrow are name co-mentions, labelled as such. Never draw an undeclared edge.
- Default table: sample → FCT_PRODUCT_MASTER; other projects → most-fed target table. Labels use project system names. Layers are a sample concept (`builtIn`); generic projects have source/target roles.
- Handle ids `s:<column>` / `t:<column>` with `*` for the header so an edge never points at a missing handle; rows are capped (10) with collapse/show-all. Keep zoom, fullscreen (`useFullscreen`), filters and upstream/downstream tracing working.
