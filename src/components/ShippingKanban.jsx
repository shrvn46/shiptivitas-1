import React, { Component } from "react";
import PropTypes from "prop-types";
import dragula from "dragula";
import "dragula/dist/dragula.css";
import "./ShippingKanban.css";

/* Three lanes */
var LANES = [
  { key: "backlog", title: "Backlog", colorClass: "lane-backlog" },
  { key: "in-progress", title: "In Progress", colorClass: "lane-in-progress" },
  { key: "complete", title: "Complete", colorClass: "lane-complete" },
];

// localStorage key for persistence
var STORAGE_KEY = "shiptivitas-kanban-v1";

export default class ShippingKanban extends Component {
  constructor(props) {
    super(props);

    // unique suffix for generated ids
    this._uniqueSeed = String(Date.now()) + "-" + Math.floor(Math.random() * 10000);

    // normalize incoming tasks (ensure stable string ids and fields)
    var tasks = (props.tasks || []).map(function (t, idx) {
      var hasId = t && typeof t.id !== "undefined" && t.id !== null;
      var hasTitle = t && typeof t.title !== "undefined" && t.title !== null;
      var hasDesc = t && typeof t.description !== "undefined" && t.description !== null;

      return {
        id: hasId ? String(t.id) : "auto-" + idx + "-" + this._uniqueSeed,
        title: hasTitle ? String(t.title) : ("Task " + idx),
        description: hasDesc ? String(t.description) : "",
      };
    }, this);

    // default state (all tasks in backlog per acceptance criteria)
    var defaultState = {
      backlog: tasks.slice(),
      "in-progress": [],
      complete: [],
    };

    // try to load saved state from localStorage (if valid)
    var loaded = null;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object"
            && Array.isArray(parsed.backlog)
            && Array.isArray(parsed["in-progress"])
            && Array.isArray(parsed.complete)) {
          loaded = {
            backlog: parsed.backlog,
            "in-progress": parsed["in-progress"],
            complete: parsed.complete
          };
        }
      }
    } catch (e) {
      loaded = null;
    }

    this.state = loaded ? loaded : defaultState;

    // refs must point to the element that *contains* the cards (lane-cards)
    this.refsMap = {
      backlog: React.createRef(),
      "in-progress": React.createRef(),
      complete: React.createRef(),
    };

    this.drake = null;
    this.onChange = props.onChange || function () {};
  }

  componentDidMount() {
    // small delay to ensure refs are mounted
    setTimeout(function () { this.initDragula(); }.bind(this), 0);
  }

  componentWillUnmount() {
    this.destroyDragula();
  }

  componentDidUpdate(prevProps) {
    // if parent sends new tasks prop, reset to that list (and persist)
    if (prevProps.tasks !== this.props.tasks) {
      var tasks = (this.props.tasks || []).map(function (t, idx) {
        var hasId = t && typeof t.id !== "undefined" && t.id !== null;
        var hasTitle = t && typeof t.title !== "undefined" && t.title !== null;
        var hasDesc = t && typeof t.description !== "undefined" && t.description !== null;

        return {
          id: hasId ? String(t.id) : "auto-" + idx + "-" + this._uniqueSeed,
          title: hasTitle ? String(t.title) : ("Task " + idx),
          description: hasDesc ? String(t.description) : "",
        };
      }, this);

      var next = {
        backlog: tasks,
        "in-progress": [],
        complete: [],
      };

      this.setState(next, function () { this._persistState(); }.bind(this));
    }
  }

  // persist current board to localStorage
  _persistState() {
    try {
      var snapshot = {
        backlog: this.state.backlog || [],
        "in-progress": this.state["in-progress"] || [],
        complete: this.state.complete || [],
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch (e) {
      // ignore storage errors
    }
  }

  initDragula() {
    // ensure single instance
    this.destroyDragula();

    var containers = [];
    if (this.refsMap.backlog && this.refsMap.backlog.current) containers.push(this.refsMap.backlog.current);
    if (this.refsMap["in-progress"] && this.refsMap["in-progress"].current) containers.push(this.refsMap["in-progress"].current);
    if (this.refsMap.complete && this.refsMap.complete.current) containers.push(this.refsMap.complete.current);

    var self = this;

    var options = {
      // robust moves: allow drag start when user clicks inside the card (or uses title)
      moves: function (el, source, handle /*, sibling */) {
        if (!handle) return false;

        var node = handle;
        if (node.nodeType === 3 && node.parentNode) node = node.parentNode;

        var depth = 0;
        while (node && depth < 20) {
          if (node.classList && node.classList.contains) {
            if (node.classList.contains("card-title") || node.classList.contains("drag-handle")) return true;
            if (node.classList.contains("kanban-card")) return true;
          }
          if (node === el) break;
          node = node.parentNode;
          depth++;
        }

        try {
          if (handle && handle.closest && handle.closest(".kanban-card")) return true;
        } catch (e) {}

        return false;
      },
      accepts: function () { return true; },
      copy: false,
      revertOnSpill: true,
      removeOnSpill: false,
      mirrorContainer: (typeof document !== "undefined" && document.body) ? document.body : null,
      direction: "vertical",
    };

    this.drake = dragula(containers, options);

    // Drop handler: cancel DOM mutation and update React state (React is source of truth)
    this.drake.on("drop", function (el, target, source, sibling) {
      try {
        var idAttr = el.getAttribute("data-id");
        var id = (idAttr === null || idAttr === "null" || typeof idAttr === "undefined") ? null : String(idAttr);
        var fromLane = source.getAttribute("data-lane");
        var toLane = target.getAttribute("data-lane");

        // compute intended index based on sibling
        var newIndex = 0;
        if (sibling) {
          var siblings = Array.prototype.slice.call(target.children || []);
          newIndex = siblings.indexOf(sibling);
          if (newIndex === -1) newIndex = siblings.length;
        } else {
          var len = (target.children && target.children.length) ? target.children.length : 0;
          newIndex = len;
        }

        // revert DOM mutation — keep React state authoritative
        try {
          if (self.drake && typeof self.drake.cancel === "function") self.drake.cancel();
        } catch (e) {}

        // update React state based on id/title
        self.setState(function (prev) {
          var clonePrev = {
            backlog: (prev.backlog || []).slice(),
            "in-progress": (prev["in-progress"] || []).slice(),
            complete: (prev.complete || []).slice(),
          };

          // find and remove by id or title, return item + fromLane + index
          function findAndRemoveByIdOrTitleWithIndex(targetId) {
            for (var laneKey in clonePrev) {
              if (!clonePrev.hasOwnProperty(laneKey)) continue;
              var arr = clonePrev[laneKey] || [];
              for (var i = 0; i < arr.length; i++) {
                var it = arr[i];
                var itId = (typeof it.id !== "undefined" && it.id !== null) ? String(it.id) : null;
                var itTitle = (typeof it.title !== "undefined" && it.title !== null) ? String(it.title) : null;
                if ((targetId && itId === targetId) || (targetId && itTitle === targetId)) {
                  return { item: arr.splice(i, 1)[0], fromLane: laneKey, index: i };
                }
              }
            }
            return null;
          }

          var movedResult = null;
          if (id) movedResult = findAndRemoveByIdOrTitleWithIndex(id);

          if (!movedResult) {
            var draggedTitle = null;
            try {
              var titleEl = el.querySelector && el.querySelector(".card-title");
              if (titleEl && titleEl.innerText) draggedTitle = String(titleEl.innerText).trim();
            } catch (e) { draggedTitle = null; }

            if (draggedTitle) movedResult = findAndRemoveByIdOrTitleWithIndex(draggedTitle);
          }

          var movedItem = null;
          var originalIndex = null;
          var originalLane = fromLane;

          if (movedResult && movedResult.item) {
            movedItem = movedResult.item;
            originalIndex = movedResult.index;
            originalLane = movedResult.fromLane;
          } else {
            var fallbackId = id || ("tmp-" + Date.now());
            var titleText = (el && el.querySelector && el.querySelector(".card-title") && el.querySelector(".card-title").innerText)
              ? String(el.querySelector(".card-title").innerText).trim()
              : ("Task " + fallbackId);
            movedItem = { id: fallbackId, title: titleText, description: "" };
            originalIndex = null;
          }

          movedItem.status = toLane;

          var destArr = clonePrev[toLane] || [];

          // adjust index if moving within same lane
          var boundedIndex = newIndex;
          if (originalLane === toLane && typeof originalIndex === "number") {
            if (originalIndex < boundedIndex) boundedIndex = boundedIndex - 1;
          }

          if (boundedIndex < 0) boundedIndex = 0;
          if (boundedIndex > destArr.length) boundedIndex = destArr.length;

          destArr.splice(boundedIndex, 0, movedItem);

          // ensure clonePrev updated
          clonePrev[toLane] = destArr;

          // callback
          try {
            self.onChange({ id: movedItem.id, fromLane: (movedResult ? movedResult.fromLane : fromLane), toLane: toLane, newIndex: boundedIndex });
          } catch (e) {}

          return clonePrev;
        }, function () {
          // persist after setState completes
          try { self._persistState(); } catch (e) {}
        });
      } catch (outerErr) {
        try { if (self.drake && typeof self.drake.cancel === "function") self.drake.cancel(); } catch (e) {}
      }
    });
  }

  destroyDragula() {
    if (this.drake) {
      try { this.drake.destroy(); } catch (e) {}
      this.drake = null;
    }
  }

  render() {
    var state = this.state || {};

    return (
      <div className="shipping-kanban-root">
        <div className="kanban-header">
          <h2>Shipping Requests (Kanban)</h2>
        </div>

        <div className="kanban-board">
          {LANES.map(function (lane) {
            var laneItems = state[lane.key] || [];
            var count = laneItems.length || 0;

            return (
              <div
                key={lane.key}
                className={"Swimlane-column Kanban-lane " + lane.colorClass}
              >
                <div className="lane-title">
                  <span>{lane.title}</span>
                  <span className="lane-count">({count})</span>
                </div>

                {/* IMPORTANT: attach ref & data-lane to the element that contains card elements */}
                <div
                  className="lane-cards"
                  ref={this.refsMap[lane.key]}
                  data-lane={lane.key}
                >
                  {laneItems.map(function (task) {
                    var stableId = String((task && (typeof task.id !== "undefined" && task.id !== null)) ? task.id : ("lane-" + lane.key + "-" + this._uniqueSeed));
                    var keyVal = lane.key + "-" + stableId; // stable key (no idx)

                    return (
                      <div
                        key={keyVal}
                        className={"kanban-card card--" + lane.key}
                        data-id={stableId}
                        title={task && task.description ? task.description : ""}
                      >
                        <div className="card-title">{(task && task.title) ? task.title : "Untitled Task"}</div>
                        {(task && task.description) ? <div className="card-desc">{task.description}</div> : null}
                      </div>
                    );
                  }, this)}
                </div>
              </div>
            );
          }, this)}
        </div>
      </div>
    );
  }
}

ShippingKanban.propTypes = {
  tasks: PropTypes.arrayOf(PropTypes.object),
  onChange: PropTypes.func,
};

ShippingKanban.defaultProps = {
  tasks: [],
  onChange: function () {},
};
