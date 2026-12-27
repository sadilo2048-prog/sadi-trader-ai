export function buildAgahExtractionScript(maxText: number, maxTables: number, maxRows: number): string {
  return `
    (function () {
      try {
        const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
        const visible = (element) => {
          if (!element || !element.getClientRects || element.getClientRects().length === 0) return false;
          const style = window.getComputedStyle(element);
          return style.display !== "none" && style.visibility !== "hidden";
        };
        const tableSelector = [
          "table", "[role='grid']", "[role='table']", "[aria-rowcount]",
          "[data-testid*='grid']", "[data-testid*='table']",
          ".ag-root", ".MuiDataGrid-root", ".ant-table",
          ".el-table", ".vxe-table", ".dx-datagrid", ".k-grid"
        ].join(",");
        const rowSelector = [
          "tr", "[role='row']", "[aria-rowindex]", "[data-rowindex]",
          ".ag-row", ".MuiDataGrid-row",
          ".el-table__row", ".vxe-body--row", ".dx-row", ".k-grid-content tr"
        ].join(",");
        const cellSelector = [
          "th", "td", "[role='columnheader']", "[role='gridcell']",
          "[role='cell']", "[aria-colindex]", "[data-colindex]", "[data-field]",
          ".ag-cell", ".MuiDataGrid-cell",
          ".el-table__cell", ".vxe-cell", ".dx-cell"
        ].join(",");
        const tables = [];
        const seenRows = new Set();
        const seenTables = new Set();
        const containers = Array.from(document.querySelectorAll(tableSelector)).filter(visible);
        for (const container of containers) {
          const rows = [];
          const rowElements = Array.from(container.querySelectorAll(rowSelector)).filter(visible);
          for (const row of rowElements) {
            if (seenRows.has(row)) continue;
            seenRows.add(row);
            const cells = Array.from(row.querySelectorAll(cellSelector))
              .filter(visible)
              .map((cell) => clean(cell.innerText || cell.textContent));
            const rowText = cells.some(Boolean) ? cells.join(" | ") : clean(row.innerText || row.textContent);
            if (rowText) rows.push(rowText.slice(0, 1000));
            if (rows.length >= ${maxRows}) break;
          }
          if (!rows.length) continue;
          const signature = rows.join("\\n");
          if (seenTables.has(signature)) continue;
          seenTables.add(signature);
          tables.push(rows);
          if (tables.length >= ${maxTables}) break;
        }
        const links = Array.from(document.querySelectorAll("a[href]"))
          .filter(visible)
          .map((anchor) => ({
            href: String(anchor.href || ""),
            label: clean(anchor.innerText || anchor.getAttribute("aria-label") || anchor.textContent).slice(0, 120)
          }))
          .filter((link) => link.href.startsWith("https://") && link.label)
          .slice(0, 250);
        const payload = {
          type: "SADI_AGAH_VISIBLE_PAGE",
          title: clean(document.title),
          url: location.href,
          text: clean(document.body ? document.body.innerText : "").slice(0, ${maxText}),
          tables: tables,
          links: links
        };
        window.ReactNativeWebView.postMessage(JSON.stringify(payload));
      } catch (error) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: "SADI_AGAH_READ_ERROR",
          error: String(error && error.message || error).slice(0, 300)
        }));
      }
    })();
    true;
  `;
}
