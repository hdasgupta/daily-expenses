/**
 * @file backend/src/routes/swagger/swaggerDynamicOptionsScript.js
 * @description Client-side script embedded into Swagger UI HTML that calls backend lookup APIs
 *              to dynamically populate OpenAPI dropdowns (enum selects) with human-readable labels.
 * @exports SWAGGER_DYNAMIC_OPTIONS_SCRIPT
 */

export const SWAGGER_DYNAMIC_OPTIONS_SCRIPT = String.raw`
        var baseSpec = null;
        var dynamicOptionLabels = {};
        var paramSourceIndex = {};
        var dynamicLoadInFlight = false;
        var lastLoadedToken = "";

        function getActiveSwaggerToken() {
          try {
            if (window.ui && typeof window.ui.getState === "function") {
              var st = window.ui.getState();
              var v = st && st.getIn ? st.getIn(["auth", "authorized", "bearerAuth", "value"]) : "";
              var cleaned = cleanJwtToken(v);
              if (cleaned) return cleaned;
            }
          } catch (_) {}
          try {
            var stored = localStorage.getItem("authorized");
            if (stored) {
              var parsed = JSON.parse(stored);
              var sv = parsed && parsed.bearerAuth && parsed.bearerAuth.value;
              var sc = cleanJwtToken(sv);
              if (sc) return sc;
            }
          } catch (_) {}
          return "";
        }

        function buildParamSourceIndex(spec) {
          var idx = {};
          var paths = (spec && spec.paths) || {};
          Object.keys(paths).forEach(function (pathKey) {
            var methodsObj = paths[pathKey] || {};
            Object.keys(methodsObj).forEach(function (methodKey) {
              var op = methodsObj[methodKey];
              var params = (op && op.parameters) || [];
              params.forEach(function (p) {
                if (p && p["x-options-source"]) {
                  var k = methodKey.toUpperCase() + " " + pathKey + "|" + p.in + "|" + p.name;
                  idx[k] = p["x-options-source"];
                }
              });
            });
          });
          return idx;
        }

        function extractRowsFromResponse(data, listField) {
          if (Array.isArray(data)) return data;
          if (data && listField && Array.isArray(data[listField])) return data[listField];
          if (data && Array.isArray(data.rows)) return data.rows;
          if (data && Array.isArray(data.data)) return data.data;
          return [];
        }

        function formatOptionLabel(row, cfg, val) {
          var main = row && cfg.labelField && row[cfg.labelField] != null
            ? String(row[cfg.labelField]).trim()
            : "";
          var sec = row && cfg.secondaryField && row[cfg.secondaryField] != null
            ? String(row[cfg.secondaryField]).trim()
            : "";
          if (main && main !== val) {
            return sec ? main + " — " + sec + " (" + val + ")" : main + " (" + val + ")";
          }
          return sec ? val + " — " + sec : val;
        }

        function applyDynamicLabelsToDom() {
          try {
            var container = document.getElementById("swagger-ui");
            if (!container) return;
            var rows = container.querySelectorAll("tr[data-param-name][data-param-in]");
            for (var i = 0; i < rows.length; i++) {
              var tr = rows[i];
              var sel = tr.querySelector("select");
              if (!sel) continue;
              var opblock = tr.closest(".opblock");
              if (!opblock) continue;
              var pathEl = opblock.querySelector(".opblock-summary-path");
              var methodEl = opblock.querySelector(".opblock-summary-method");
              if (!pathEl || !methodEl) continue;
              var opPath = (pathEl.getAttribute("data-path") || pathEl.textContent || "").trim();
              var opMethod = (methodEl.textContent || "").trim().toUpperCase();
              var pName = tr.getAttribute("data-param-name") || "";
              var pIn = tr.getAttribute("data-param-in") || "";
              var srcKey = paramSourceIndex[opMethod + " " + opPath + "|" + pIn + "|" + pName];
              if (!srcKey || !dynamicOptionLabels[srcKey]) continue;
              var labelMap = dynamicOptionLabels[srcKey];
              var opts = sel.options || [];
              for (var j = 0; j < opts.length; j++) {
                var opt = opts[j];
                if (!opt.value) continue;
                var desired = labelMap[opt.value];
                if (desired && opt.textContent !== desired) {
                  opt.textContent = desired;
                }
              }
            }
          } catch (_) {}
        }

        function injectDynamicEnumsIntoSpec(spec, valuesBySource) {
          var cloned = JSON.parse(JSON.stringify(spec));
          var paths = cloned.paths || {};
          Object.keys(paths).forEach(function (pathKey) {
            var methodsObj = paths[pathKey] || {};
            Object.keys(methodsObj).forEach(function (methodKey) {
              var op = methodsObj[methodKey];
              var params = (op && op.parameters) || [];
              params.forEach(function (p) {
                var srcKey = p && p["x-options-source"];
                if (!srcKey) return;
                var vals = valuesBySource[srcKey];
                if (Array.isArray(vals) && vals.length > 0) {
                  p.schema = Object.assign({}, p.schema || { type: "string" }, {
                    type: "string",
                    enum: vals,
                  });
                }
              });
            });
          });
          return cloned;
        }

        function loadDynamicDropdowns(force) {
          var token = getActiveSwaggerToken();
          if (!token || !baseSpec || !window.ui || !window.ui.specActions) return Promise.resolve();
          if (dynamicLoadInFlight) return Promise.resolve();
          if (!force && token === lastLoadedToken) return Promise.resolve();

          var sources = baseSpec["x-dynamic-option-sources"] || {};
          var keys = Object.keys(sources);
          if (!keys.length) return Promise.resolve();

          dynamicLoadInFlight = true;
          var refreshBtn = document.getElementById("refresh-options-btn");
          if (refreshBtn) {
            refreshBtn.style.display = "inline-flex";
            refreshBtn.textContent = "Loading options…";
          }

          var valuesBySource = {};
          var nextLabels = {};
          var tasks = keys.map(function (sourceKey) {
            var cfg = sources[sourceKey];
            if (!cfg || !cfg.endpoint) return Promise.resolve();
            return fetch(cfg.endpoint, {
              headers: { Authorization: "Bearer " + token, Accept: "application/json" },
            })
              .then(function (r) {
                if (!r.ok) return null;
                return r.json();
              })
              .then(function (data) {
                if (!data) return;
                var list = extractRowsFromResponse(data, cfg.listField);
                var vals = [];
                var seen = {};
                var lmap = {};
                for (var i = 0; i < list.length; i++) {
                  var row = list[i];
                  if (!row || row[cfg.valueField] == null) continue;
                  var val = String(row[cfg.valueField]).trim();
                  if (!val || seen[val]) continue;
                  seen[val] = true;
                  vals.push(val);
                  lmap[val] = formatOptionLabel(row, cfg, val);
                }
                if (vals.length > 0) {
                  valuesBySource[sourceKey] = vals;
                  nextLabels[sourceKey] = lmap;
                }
              })
              .catch(function () {});
          });

          return Promise.all(tasks)
            .then(function () {
              lastLoadedToken = token;
              dynamicOptionLabels = nextLabels;
              var loadedCount = Object.keys(valuesBySource).length;
              if (loadedCount > 0 && window.ui && window.ui.specActions) {
                var enriched = injectDynamicEnumsIntoSpec(baseSpec, valuesBySource);
                window.ui.specActions.updateJsonSpec(enriched);
                setTimeout(applyDynamicLabelsToDom, 80);
              }
              if (refreshBtn) {
                refreshBtn.textContent = "Refresh Options (" + loadedCount + ")";
              }
            })
            .finally(function () {
              dynamicLoadInFlight = false;
            });
        }

        var domObserver = new MutationObserver(function () {
          applyDynamicLabelsToDom();
        });
        var swaggerRootEl = document.getElementById("swagger-ui");
        if (swaggerRootEl) {
          domObserver.observe(swaggerRootEl, { childList: true, subtree: true });
          swaggerRootEl.addEventListener("click", function (ev) {
            var target = ev.target;
            if (target && target.closest && target.closest(".auth-btn-wrapper")) {
              setTimeout(function () {
                var tok = getActiveSwaggerToken();
                if (tok) {
                  setAuthPill("Authorized");
                  loadDynamicDropdowns(true);
                } else {
                  setAuthPill("");
                }
              }, 250);
            }
          });
        }
`;
