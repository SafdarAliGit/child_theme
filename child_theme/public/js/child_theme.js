/* Child Theme — child-table column visibility (> 10 columns).
 * Copied from erpnext_theme: Configure Columns sum bar, Frappe 16 horizontal
 * scroll backport, column-width error suppression, Add/Remove Columns search,
 * and link-dropdown clip fix for scroll mode. */

/* ── Configure Columns: row numbers + live column-width sum ── */
(function () {
    function refresh(formGroup) {
        const $fg = $(formGroup);
        let total = 0;

        $fg.find(".selected-fields .fields_order").each(function (i) {
            const $row = $(this);
            let $badge = $row.find(".row-num-badge");
            if (!$badge.length) {
                $badge = $('<span class="row-num-badge"></span>');
                $row.find(".col-6").prepend($badge);
            }
            $badge.text(i + 1);
            total += parseInt($row.find(".column-width").val(), 10) || 0;
        });

        const $bar = $fg.find(".col-width-sum-bar");
        $bar.find(".col-width-sum-value").text(total);
        /* > 10 is now valid (horizontal scroll kicks in), so show info instead of error */
        $bar.removeClass("sum-ok sum-over sum-scroll")
            .addClass(total > 10 ? "sum-scroll" : "sum-ok");
        $bar.find(".col-width-sum-of").text(total > 10 ? "↔ scrollable" : "units");
    }

    function setup(formGroup) {
        const $fg = $(formGroup);
        if ($fg.find(".col-width-sum-bar").length) return;

        $fg.find(".selected-fields")
            .addClass("has-sum-bar")
            .after(
                `<div class="col-width-sum-bar">` +
                    `<div class="col-1"></div>` +
                    `<div class="col-6 col-width-sum-label">Total</div>` +
                    `<div class="col-4 col-width-sum-display">` +
                        `<span class="col-width-sum-value">0</span>` +
                        `<span class="col-width-sum-of">units</span>` +
                    `</div>` +
                    `<div class="col-1"></div>` +
                `</div>`
            );

        /* Delegated events on the stable formGroup element */
        $fg.on("input.cfgcol", ".column-width", function () { refresh(formGroup); });
        $fg.on("click.cfgcol", ".remove-field", function () {
            requestAnimationFrame(function () { refresh(formGroup); });
        });

        /* Watch for rows being swapped/added inside .selected-fields (drag sort, add columns) */
        const sfEl = $fg.find(".selected-fields")[0];
        if (sfEl) {
            new MutationObserver(function () { refresh(formGroup); })
                .observe(sfEl, { childList: true });
        }

        refresh(formGroup);
    }

    /* Detect when the Configure Columns dialog structure lands in the DOM */
    new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
            m.addedNodes.forEach(function (node) {
                if (node.nodeType !== 1) return;
                /* Either the node itself or a descendant may be .selected-fields */
                const candidates = $(node).hasClass("selected-fields")
                    ? [node]
                    : Array.from(node.querySelectorAll(".selected-fields"));
                candidates.forEach(function (sf) {
                    const fg = sf.closest(".form-group");
                    if (fg) setup(fg);
                });
            });
        });
    }).observe(document.body, { childList: true, subtree: true });
}());

/* ── Frappe 16 child-table horizontal scroll — backported to Frappe 15 ──
 *
 * Grid is `export default class Grid` — it is NEVER assigned to
 * frappe.ui.form.Grid, so prototype patching via that path is a no-op.
 * frappe.ui.form.ControlTable IS globally accessible and always calls
 * new Grid(...) inside make(). We hook there, grab the first Grid
 * instance, reach its prototype via Object.getPrototypeOf(), and patch
 * setup_visible_columns once for all current and future instances.
 */
(function () {
    var done = false;

    /* The patched setup_visible_columns — identical to v15 except the
       `if (total_colsize > 11) return false;` line is removed. */
    function patchedSetupVisibleColumns() {
        if (this.visible_columns && this.visible_columns.length > 0) return;

        this.user_defined_columns = [];
        this.setup_user_defined_columns();

        var total_colsize = 1;
        var fields =
            this.user_defined_columns && this.user_defined_columns.length > 0
                ? this.user_defined_columns
                : this.editable_fields || this.docfields;

        this.visible_columns = [];

        for (var ci in fields) {
            var _df = fields[ci];
            var df =
                this.user_defined_columns && this.user_defined_columns.length > 0
                    ? _df
                    : this.fields_map[_df.fieldname];

            if (
                df &&
                !df.hidden &&
                (this.editable_fields || df.in_list_view) &&
                ((this.frm && this.frm.get_perm(df.permlevel, "read")) || !this.frm) &&
                !frappe.model.layout_fields.includes(df.fieldtype)
            ) {
                if (df.columns) {
                    df.colsize = df.columns;
                } else {
                    this.update_default_colsize(df);
                }

                if (
                    df.fieldtype === "Link" &&
                    !df.formatter &&
                    df.parent &&
                    frappe.meta.docfield_map[df.parent]
                ) {
                    var docfield = frappe.meta.docfield_map[df.parent][df.fieldname];
                    if (docfield && docfield.formatter) {
                        df.formatter = docfield.formatter;
                    }
                }

                total_colsize += df.colsize;
                /* v16: no cutoff — ALL in_list_view columns are included */
                this.visible_columns.push([df, df.colsize]);
            }
        }

        /* Redistribute only when columns fit; the while condition handles it */
        var passes = 0;
        while (total_colsize < 11 && passes < 12) {
            for (var i in this.visible_columns) {
                var vcdf = this.visible_columns[i][0];
                var colsize = this.visible_columns[i][1];
                if (colsize > 1 && colsize < 11 && frappe.model.is_non_std_field(vcdf.fieldname)) {
                    if (
                        passes < 3 &&
                        ["Int", "Currency", "Float", "Check", "Percent"].indexOf(vcdf.fieldtype) !== -1
                    ) {
                        continue;
                    }
                    this.visible_columns[i][1] += 1;
                    total_colsize++;
                }
                if (total_colsize > 10) break;
            }
            passes++;
        }

        /* Add column-limit-reached to the container so CSS enables scroll */
        var $container = this.wrapper && this.wrapper.find(".form-grid-container");
        if ($container && $container.length) {
            $container.toggleClass("column-limit-reached", total_colsize > 10);
        }
    }

    function patchViaInstance(gridInstance) {
        if (done) return;
        var proto = Object.getPrototypeOf(gridInstance);
        if (!proto || typeof proto.setup_visible_columns !== "function") return;
        done = true;
        proto.setup_visible_columns = patchedSetupVisibleColumns;
    }

    function applyPatch() {
        /* 1. Hook ControlTable.prototype.make — fires for every future grid */
        var _origMake = frappe.ui.form.ControlTable.prototype.make;
        frappe.ui.form.ControlTable.prototype.make = function () {
            _origMake.call(this);
            if (this.grid) patchViaInstance(this.grid);
        };

        /* 2. Reach any Grid instance already created (cur_frm.grids) */
        if (window.cur_frm && cur_frm.grids) {
            for (var i = 0; i < cur_frm.grids.length; i++) {
                if (cur_frm.grids[i].grid) {
                    patchViaInstance(cur_frm.grids[i].grid);
                    break;
                }
            }
        }

        /* 3. Fallback: any rendered .grid-row in the DOM */
        if (!done) {
            var rows = document.querySelectorAll(".grid-row");
            for (var j = 0; j < rows.length; j++) {
                var gr = $(rows[j]).data("grid_row");
                if (gr && gr.grid) { patchViaInstance(gr.grid); break; }
            }
        }
    }

    if (window.frappe && frappe.ui && frappe.ui.form && frappe.ui.form.ControlTable) {
        applyPatch();
    } else {
        document.addEventListener("DOMContentLoaded", function () {
            if (frappe.ui && frappe.ui.form && frappe.ui.form.ControlTable) {
                applyPatch();
            }
        });
    }
}());

/* ── Suppress the "column width > 10" validation error ──────────────────
 * GridRow is an ES module bundled inside frappe — its prototype is not
 * reachable as frappe.ui.form.GridRow. The only global chokepoint is
 * frappe.throw, which is what validate_columns_width() calls.
 * We intercept it for this one message and pass everything else through.
 * ──────────────────────────────────────────────────────────────────────── */
(function () {
    function patchFrappeThrow() {
        var _orig = frappe.throw;
        frappe.throw = function (msg) {
            var text = (typeof msg === "string") ? msg
                     : (msg && typeof msg.message === "string") ? msg.message
                     : "";
            /* Suppress the v15 column-width limit error; the grid scrolls now */
            if (text.indexOf("column width cannot be more than 10") !== -1) {
                return;
            }
            return _orig.apply(this, arguments);
        };
    }

    if (window.frappe && typeof frappe.throw === "function") {
        patchFrappeThrow();
    } else {
        document.addEventListener("DOMContentLoaded", function () {
            if (typeof frappe.throw === "function") patchFrappeThrow();
        });
    }
}());

/* ── Live search inside the "Add / Remove Columns" MultiCheck dialog ─────
 * The dialog opens with a MultiCheck field (.unit-checkbox items).
 * We inject a search input above the list and filter in real time.
 * Guard: only modals whose title ends with " Fields" get the search box,
 * matching the "{DocType} Fields" pattern that Frappe generates.
 * ──────────────────────────────────────────────────────────────────────── */
(function () {
    function injectSearch(modal) {
        var $modal = $(modal);
        if ($modal.data("multicheck-search-injected")) return;
        var $checkboxes = $modal.find(".unit-checkbox");
        if (!$checkboxes.length) return;
        var title = ($modal.find(".modal-title").text() || "").trim();
        if (!title.endsWith("Fields")) return;   /* only column-selector dialogs */

        $modal.data("multicheck-search-injected", true);

        /* Build the search input and inject it above the checkbox list */
        var $wrap = $(`
            <div class="mcs-search-wrap">
                <span class="mcs-search-icon">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                         stroke="currentColor" stroke-width="2.5"
                         stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="11" cy="11" r="8"/>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"/>
                    </svg>
                </span>
                <input type="text" class="mcs-search-input" placeholder="Search fields…"
                       autocomplete="off" spellcheck="false">
                <button class="mcs-clear-btn" style="display:none;" title="Clear">&#x2715;</button>
            </div>
        `);

        /* Insert above the first .frappe-control inside modal-body */
        var $target = $modal.find(".modal-body .frappe-control").first();
        if ($target.length) {
            $target.before($wrap);
        } else {
            $modal.find(".modal-body").prepend($wrap);
        }

        var $input = $wrap.find(".mcs-search-input");
        var $clear = $wrap.find(".mcs-clear-btn");

        function applyFilter() {
            var q = $input.val().toLowerCase().trim();
            $clear.toggle(q.length > 0);
            $modal.find(".unit-checkbox").each(function () {
                var label = ($(this).find("label").text() || "").toLowerCase();
                $(this).toggle(!q || label.indexOf(q) !== -1);
            });
        }

        $input.on("input", applyFilter);
        $clear.on("click", function () {
            $input.val("").trigger("input").trigger("focus");
        });

        /* Clear search when dialog is hidden so it's fresh next open */
        $modal.one("hide.bs.modal", function () {
            $input.val("").trigger("input");
        });

        /* Auto-focus the search box once Bootstrap has fully shown the modal */
        $modal.one("shown.bs.modal", function () { $input.trigger("focus"); });
    }

    /* Watch for the dialog's checkbox list appearing in DOM */
    new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
            m.addedNodes.forEach(function (node) {
                if (node.nodeType !== 1) return;
                var $modal = $(node).hasClass("modal")
                    ? $(node)
                    : $(node).closest(".modal");
                if ($modal.length) injectSearch($modal[0]);
            });
        });
    }).observe(document.body, { childList: true, subtree: true });
}());

/* ── IIFE 5: Fix link-field dropdown clipped by scroll-mode overflow ──
   overflow-x:auto forces overflow-y:auto (CSS spec), which clips the
   awesomplete dropdown.  Toggle a class while the dropdown is open so
   CSS can temporarily lift the clip.                                   */
(function () {
    function getScrollContainer(target) {
        return target && target.closest
            ? target.closest(".form-grid-container.column-limit-reached")
            : null;
    }

    document.addEventListener("awesomplete-open", function (e) {
        var c = getScrollContainer(e.target);
        if (c) c.classList.add("grid-has-open-dropdown");
    }, true);

    document.addEventListener("awesomplete-close", function (e) {
        var c = getScrollContainer(e.target);
        if (c) c.classList.remove("grid-has-open-dropdown");
    }, true);

    /* Frappe also hides awesomplete via blur — catch that too */
    document.addEventListener("blur", function (e) {
        if (!e.target || !e.target.closest) return;
        var c = getScrollContainer(e.target);
        if (c) {
            /* Small delay so a click-on-suggestion still fires first */
            setTimeout(function () {
                if (!c.querySelector(".awesomplete ul[aria-expanded='true']")) {
                    c.classList.remove("grid-has-open-dropdown");
                }
            }, 200);
        }
    }, true);
}());
