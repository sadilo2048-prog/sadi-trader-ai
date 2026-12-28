export function buildAgahExtractionScript(maxText: number, maxTables: number, maxRows: number): string {
  return `
    (function () {
      try {
        const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
        const visible = (element) => {
          if (!element || !element.getClientRects || element.getClientRects().length === 0) return false;
          const style = window.getComputedStyle(element);
          return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
        };
        const blocked = /logout|signout|log-out|cancel|void|submit|execute|place-order|new-order|buy|sell|withdraw|transfer|payment|ثبت.?سفارش|خرید|فروش|ابطال|لغو/i;
        const safeHost = (raw) => {
          try {
            const url = new URL(raw, location.href);
            return url.protocol === "https:" && (url.hostname === "agah.com" || url.hostname.endsWith(".agah.com")) && !blocked.test(url.pathname);
          } catch (_) { return false; }
        };

        // Expand only explicitly identified, collapsed navigation menus. Never click generic buttons.
        const menuCandidates = Array.from(document.querySelectorAll("button,[role='button'],[aria-expanded='false']"))
          .filter(visible)
          .filter((element) => {
            const label = clean(element.innerText || element.getAttribute("aria-label") || element.getAttribute("title") || "");
            const classes = String(element.className || "");
            const collapsed = element.getAttribute("aria-expanded") === "false";
            const menuSemantics = collapsed || element.hasAttribute("aria-haspopup") || /menu-toggle|nav-toggle|drawer-toggle/i.test(classes);
            return menuSemantics && /menu|navigation|nav|more|منو|بیشتر|ناوبری/i.test(label + " " + classes) && !blocked.test(label);
          })
          .slice(0, 8);
        for (const control of menuCandidates) {
          try { control.click(); } catch (_) {}
        }

        const collect = () => {
          const tableSelector = [
            "table", "[role='grid']", "[role='table']", "[aria-rowcount]",
            "[data-testid*='grid']", "[data-testid*='table']", "[data-qa*='grid']", "[data-qa*='table']",
            ".ag-root", ".MuiDataGrid-root", ".ant-table", ".el-table", ".vxe-table", ".dx-datagrid", ".k-grid",
            "[class*='table-container']", "[class*='tableBody']", "[class*='grid-container']",
            "[class*='portfolio-table']", "[class*='portfolio-list']", "[class*='portfolio']",
            "[class*='holding-list']", "[class*='holding']", "[class*='asset-list']",
            "[class*='position-list']", "[data-testid*='portfolio']", "[data-qa*='portfolio']"
          ].join(",");
          const rowSelector = [
            "tr", "[role='row']", "[aria-rowindex]", "[data-rowindex]", "[data-row-key]", "[data-row-id]",
            ".ag-row", ".MuiDataGrid-row", ".el-table__row", ".vxe-body--row", ".dx-row", ".k-grid-content tr",
            "[class*='table-row']", "[class*='grid-row']", "[class*='row-item']",
            "[class*='portfolio-row']", "[class*='holding-row']", "[class*='asset-row']",
            "[class*='position-row']", "[class*='list-item']", "[class*='header-row']",
            "[class*='table-header']", "li", "[role='listitem']"
          ].join(",");
          const cellSelector = [
            "th", "td", "[role='columnheader']", "[role='gridcell']", "[role='cell']",
            "[aria-colindex]", "[data-colindex]", "[data-field]", "[data-col]",
            ".ag-cell", ".MuiDataGrid-cell", ".el-table__cell", ".vxe-cell", ".dx-cell",
            "[class*='table-cell']", "[class*='grid-cell']"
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
              let cells = Array.from(row.querySelectorAll(cellSelector))
                .filter(visible)
                .map((cell) => clean(cell.innerText || cell.textContent));
              const nonEmptyCellCount = cells.reduce((count, cell) => count + (cell ? 1 : 0), 0);
              // Some mobile portfolio views render each row as flex children, not table cells.
              // Preserve empty positions in both paths so column indexes remain aligned.
              if (nonEmptyCellCount < 2) {
                const childCells = Array.from(row.children || [])
                  .filter(visible)
                  .map((cell) => clean(cell.innerText || cell.textContent));
                const nonEmptyChildCount = childCells.reduce((count, cell) => count + (cell ? 1 : 0), 0);
                if (nonEmptyChildCount >= 2) cells = childCells;
              }
              const rowText = cells.some(Boolean) ? cells.join(" | ") : clean(row.innerText || row.textContent);
              if (rowText) rows.push(rowText.slice(0, 1000));
              if (rows.length >= __MAX_ROWS__) break;
            }
            if (!rows.length) continue;
            const signature = rows.join("\\n");
            if (seenTables.has(signature)) continue;
            seenTables.add(signature);
            tables.push(rows);
            if (tables.length >= __MAX_TABLES__) break;
          }

          const rawLinks = Array.from(document.querySelectorAll("a[href],[role='link'][href],[data-href],[data-url]"));
          const seenLinks = new Set();
          const links = [];
          for (const element of rawLinks) {
            if (!visible(element)) continue;
            const raw = element.getAttribute("href") || element.getAttribute("data-href") || element.getAttribute("data-url") || "";
            let href = "";
            try { href = new URL(raw, location.href).toString(); } catch (_) { continue; }
            const label = clean(element.innerText || element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent).slice(0, 120);
            if (!safeHost(href) || !label || blocked.test(label) || seenLinks.has(href)) continue;
            seenLinks.add(href);
            links.push({ href, label });
            if (links.length >= 250) break;
          }
          const payload = {
            type: "SADI_AGAH_VISIBLE_PAGE",
            title: clean(document.title),
            url: location.href,
            text: clean(document.body ? document.body.innerText : "").slice(0, __MAX_TEXT__),
            tables,
            links,
            expandedMenuCount: menuCandidates.length,
            discoveredLinkCount: links.length
          };
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        };
        setTimeout(collect, menuCandidates.length ? 350 : 0);
      } catch (error) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: "SADI_AGAH_READ_ERROR",
          error: String(error && error.message || error).slice(0, 300)
        }));
      }
    })();
    true;
  `.replace("__MAX_TEXT__", String(maxText)).replace("__MAX_TABLES__", String(maxTables)).replace("__MAX_ROWS__", String(maxRows));
}