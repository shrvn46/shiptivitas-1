// src/components/ShippingKanban.jsx
import React, { Component } from "react";
import dragula from "dragula";
import "dragula/dist/dragula.css";
import "./ShippingKanban.css";

/**
 ShippingKanban (class component)
 - Compatible with older React versions (no hooks)
 - Uses Dragula for drag detection, but cancels DOM mutation and updates React state
 - All tasks start in backlog (per acceptance criteria)
 Props:
  - tasks: array of { id, title, description? }  (optional)
  - onChange?: function({ id, fromLane, toLane, newIndex }) -> void (optional)
*/

var LANES = [
  { key: "backlog", title: "Backlog", colorClass: "lane-backlog" },
  { key: "in-progress", title: "In Progress", colorClass: "lane-in-progress" },
  { key: "complete", title: "Complete", colorClass: "lane-complete" },
];

function toSafeString(val) {
  if (val === null || typeof val === "undefined") return null;
  return String(val);
}

export default class ShippingKanban extends Component {
  constructor(props) {
    super(props);

    var tasks = props.tasks || [];

    // initialize state: put all tasks into backlog per acceptance criteria
    this.state = {
      backlog: tasks.slice().map(function (t, idx) {
        // ensure each initial task has at least a title (defensive)
        return {
          id: (typeof t.id !== "undefined" && t.id !== null) ? t.id : ("initial-" + idx),
          title: t.title || ("Task " + (t.id || idx)),
          description: t.description || "",
        };
      }),
      "in-progress": [],
      complete: [],
    };

    // refs for Dragula containers
    this.refsMap = {
      backlog: React.createRef(),
      "in-progress": React.createRef(),
      complete: React.createRef(),
    };

    this.drake = null;
    this.onChange = (props.onChange) ? props.onChange : function () {};
  }

  componentDidMount() {
    var self = this;
    setTimeout(function () { self.initDragula(); }, 0);
  }

  componentWillUnmount() {
    this.destroyDragula();
  }

  componentDidUpdate(prevProps) {
    if (prevProps.tasks !== this.props.tasks) {
      var tasks = this.props.tasks || [];
      this.setState({
        backlog: tasks.slice().map(function (t, idx) {
          return {
            id: (typeof t.id !== "undefined" && t.id !== null) ? t.id : ("initial-" + idx),
            title: t.title || ("Task " + (t.id || idx)),
            description: t.description || "",
          };
        }),
        "in-progress": [],
        complete: [],
      });
    }
  }

  initDragula() {
    this.destroyDragula();

    var containers = [];
    if (this.refsMap.backlog && this.refsMap.backlog.current) containers.push(this.refsMap.backlog.current);
    if (this.refsMap["in-progress"] && this.refsMap["in-progress"].current) containers.push(this.refsMap["in-progress"].current);
    if (this.refsMap.complete && this.refsMap.complete.current) containers.push(this.refsMap.complete.current);

    var self = this;

    this.drake = dragula(containers, {
      moves: function (el, source, handle, sibling) { return true; },
      accepts: function (el, target, source, sibling) { return true; },
      copy: false,
      revertOnSpill: true,
      removeOnSpill: false,
    });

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

        // revert DOM mutation
        try {
          if (self.drake && typeof self.drake.cancel === "function") {
            self.drake.cancel(true);
          }
        } catch (e) {}

        // update React state
        self.setState(function (prev) {
          var clonePrev = {
            backlog: (prev.backlog || []).slice(),
            "in-progress": (prev["in-progress"] || []).slice(),
            complete: (prev.complete || []).slice(),
          };

          // helper: find and remove by id or title and return item + fromLane + index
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
          if (id) {
            movedResult = findAndRemoveByIdOrTitleWithIndex(id);
          }

          if (!movedResult) {
            var draggedTitle = null;
            try {
              var titleEl = el.querySelector && el.querySelector(".card-title");
              if (titleEl && titleEl.innerText) draggedTitle = String(titleEl.innerText).trim();
            } catch (e) { draggedTitle = null; }

            if (draggedTitle) {
              movedResult = findAndRemoveByIdOrTitleWithIndex(draggedTitle);
            }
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
            movedItem = {
              id: fallbackId,
              title: (el && el.querySelector && el.querySelector(".card-title") && el.querySelector(".card-title").innerText)
                ? String(el.querySelector(".card-title").innerText).trim()
                : ("Task " + fallbackId),
              description: ""
            };
            originalIndex = null;
          }

          movedItem.status = toLane;

          var destArr = clonePrev[toLane] || [];

          // If moving within the same lane and originalIndex is known, adjust newIndex
          var boundedIndex = newIndex;
          if (originalLane === toLane && typeof originalIndex === "number") {
            // If the original item was before the target position, removing it shifts target left by 1
            if (originalIndex < boundedIndex) {
              boundedIndex = boundedIndex - 1;
            }
          }

          if (boundedIndex < 0) boundedIndex = 0;
          if (boundedIndex > destArr.length) boundedIndex = destArr.length;

          destArr.splice(boundedIndex, 0, movedItem);

          // callback with fromLane info (prefer real fromLane if we found it)
          try {
            self.onChange({ id: movedItem.id, fromLane: (movedResult ? movedResult.fromLane : fromLane), toLane: toLane, newIndex: boundedIndex });
          } catch (e) {}

          return clonePrev;
        });
      } catch (outerErr) {
        try { if (self.drake && typeof self.drake.cancel === "function") self.drake.cancel(true); } catch (e) {}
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
          {LANES.map((lane) => {
            var laneItems = state[lane.key] || [];
            var count = laneItems.length || 0;

            return (
              <div
                key={lane.key}
                className={"Swimlane-column Kanban-lane " + lane.colorClass}
                ref={this.refsMap[lane.key]}
                data-lane={lane.key}
                role="region"
                aria-label={lane.title}
              >
                <div className="lane-title">
                  <span>{lane.title}</span>
                  <span className="lane-count">({count})</span>
                </div>

                <div className="lane-cards">
                  {laneItems.map((task, idx) => {
                    var safeId = toSafeString((task && (typeof task.id !== "undefined" && task.id !== null)) ? task.id : null)
                      || toSafeString((task && task.title) ? task.title : null)
                      || ("lane-" + lane.key + "-" + idx);

                    var keyVal = safeId;

                    return (
                      <div
                        key={keyVal}
                        className={"kanban-card card--" + lane.key}
                        data-id={safeId}
                        title={task && task.description ? task.description : ""}
                      >
                        <div className="card-title">{(task && task.title) ? task.title : "Untitled Task"}</div>
                        {(task && task.description) ? <div className="card-desc">{task.description}</div> : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
}
