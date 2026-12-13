/*!
 * Licensed to the Apache Software Foundation (ASF) under one or more
 * contributor license agreements.  See the NOTICE file distributed with
 * this work for additional information regarding copyright ownership.
 * The ASF licenses this file to You under the Apache License, Version 2.0
 * (the "License"); you may not use this file except in compliance with
 * the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {
  packageLog,
  packageIntervalLog,
  type PackagerController,
} from "@/packageLogs";
import { Events, Logging, Settings } from "@/types";
import { Configuration } from "@/configure";
import {
  isElementNode,
  isElementRedacted,
  safeGetAttribute,
  safeGetLocalName,
} from "@/domUtils";

const intervalEvents: Array<Events.IntervalEvents> = [
  "click",
  "focus",
  "blur",
  "input",
  "change",
  "mouseover",
  "submit",
];
const windowEvents: Array<Events.WindowEvents> = ["load", "blur", "focus"];

function isPasswordInput(target: EventTarget | null): boolean {
  if (!isElementNode(target)) {
    return false;
  }
  if (safeGetLocalName(target).toLowerCase() !== "input") {
    return false;
  }
  const typeAttr = safeGetAttribute(target, "type");
  return typeof typeAttr === "string" && typeAttr.toLowerCase() === "password";
}

function isRedactedElement(target: EventTarget | null): boolean {
  return isElementRedacted(target);
}

/**
 * Maps a MouseEvent to an object containing useful information.
 * @param  {MouseEvent} e Event to extract data from
 */
export function extractMouseDetails(e: MouseEvent) {
  return {
    clicks: e.detail,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    shift: e.shiftKey,
    meta: e.metaKey,
  };
}

/** Maps a KeyboardEvent to an object containing useful infromation
 * @param {KeyboardEvent} e Event to extract data from
 */
export function extractKeyboardDetails(e: KeyboardEvent) {
  if (isPasswordInput(e.target)) {
    return null;
  }
  if (isRedactedElement(e.target)) {
    return {
      key: "[REDACTED]",
      code: "[REDACTED]",
      ctrl: e.ctrlKey,
      alt: e.altKey,
      shift: e.shiftKey,
      meta: e.metaKey,
    };
  }
  return {
    key: e.key,
    code: e.code,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    shift: e.shiftKey,
    meta: e.metaKey,
  };
}

/**
 * Maps an InputEvent to an object containing useful information.
 * @param  {InputEvent} e Event to extract data from
 */
export function extractInputDetails(e: InputEvent) {
  if (isPasswordInput(e.target)) {
    return null;
  }
  if (isRedactedElement(e.target)) {
    return {
      value: "[REDACTED]",
    };
  }
  return {
    value: (e.target as HTMLInputElement | null)?.value,
  };
}

/**
 * Maps a ChangeEvent to an object containing useful information.
 * @param  {Events.ChangeEvent} e Event to extract data from
 */
export function extractChangeDetails(e: Events.ChangeEvent) {
  if (isPasswordInput(e.target)) {
    return null;
  }
  if (isRedactedElement(e.target)) {
    return {
      value: "[REDACTED]",
    };
  }
  return {
    value: (e.target as Events.FormElement | null)?.value,
  };
}

/**
 * Maps a WheelEvent to an object containing useful information.
 * @param  {WheelEvent} e Event to extract data from
 */
export function extractWheelDetails(e: WheelEvent) {
  return {
    x: e.deltaX,
    y: e.deltaY,
    z: e.deltaZ,
  };
}

/**
 * Maps a ScrollEvent to an object containing useful information.
 */
export function extractScrollDetails() {
  return {
    x: window.scrollX,
    y: window.scrollY,
  };
}

/**
 * Maps a ResizeEvent to an object containing useful information.
 */
export function extractResizeDetails() {
  return {
    width: window.outerWidth,
    height: window.outerHeight,
  };
}

function buildDetailMaps(config: Settings.DefaultConfig) {
  const events: Events.EventDetailsMap<Events.AllowedEvents> = {
    click: extractMouseDetails,
    dblclick: extractMouseDetails,
    mousedown: extractMouseDetails,
    mouseup: extractMouseDetails,
    focus: null,
    blur: null,
    input: config.logDetails ? extractInputDetails : null,
    change: config.logDetails ? extractChangeDetails : null,
    dragstart: null,
    dragend: null,
    drag: null,
    drop: null,
    keydown: config.logDetails ? extractKeyboardDetails : null,
    mouseover: null,
  };
  const bufferedEvents: Events.EventDetailsMap<Events.BufferedEvents> = {
    wheel: extractWheelDetails,
    scroll: extractScrollDetails,
    resize: extractResizeDetails,
  };
  const refreshEvents: Events.EventDetailsMap<Events.RefreshEvents> = {
    submit: null,
  };
  return { events, bufferedEvents, refreshEvents };
}

/**
 * Defines the way information is extracted from various events.
 * @param  {Settings.Config} config Configuration object to read from.
 */
export function defineDetails(config: Settings.DefaultConfig): void {
  buildDetailMaps(config);
}

/**
 * Defines the way information is extracted from various events.
 * @param  {Settings.Config} options UserALE Configuration object to read from.
 * @param  {Events.AllowedEvents} type Event type name.
 */
export function defineCustomDetails(
  options: Settings.DefaultConfig,
  type: Events.AllowedEvents,
): Logging.DynamicDetailFunction | null | undefined {
  if (
    options instanceof Configuration &&
    (options.isPrivacyLocked() || !options.getResolvedPrivacy().captureDetails)
  ) {
    return null;
  }
  const rawPrivacy = (options as Partial<Settings.Config> | undefined)?.privacy;
  if (
    rawPrivacy &&
    typeof rawPrivacy === "object" &&
    (rawPrivacy.captureDetails === false || rawPrivacy.preset === "strict")
  ) {
    return null;
  }

  const eventType: Events.EventDetailsMap<Events.AllowedEvents> = {
    click: extractMouseDetails,
    dblclick: extractMouseDetails,
    mousedown: extractMouseDetails,
    mouseup: extractMouseDetails,
    focus: null,
    blur: null,
    load: null,
    input: options.logDetails ? extractInputDetails : null,
    change: options.logDetails ? extractChangeDetails : null,
    dragstart: null,
    dragend: null,
    drag: null,
    drop: null,
    keydown: options.logDetails ? extractKeyboardDetails : null,
    mouseover: null,
    wheel: extractWheelDetails,
    scroll: extractScrollDetails,
    resize: extractResizeDetails,
    submit: null,
  };
  return eventType[type];
}

export interface HandlerManager {
  attachHandlers: (config: Configuration) => boolean;
  detachHandlers: () => void;
}

/**
 * Creates an encapsulated DOM/window event handler manager bound to a packager.
 */
export function createHandlerManager(
  packager: Pick<PackagerController, "packageLog" | "packageIntervalLog">,
): HandlerManager {
  let events: Events.EventDetailsMap<Events.AllowedEvents> = {};
  let bufferBools: Events.EventBoolMap<Events.BufferedEvents> = {};
  let bufferedEvents: Events.EventDetailsMap<Events.BufferedEvents> = {};
  let refreshEvents: Events.EventDetailsMap<Events.RefreshEvents> = {};
  let handlerAbortController: AbortController | null = null;
  const debounceTimers = new Set<ReturnType<typeof setTimeout>>();

  const detachHandlers = (): void => {
    if (handlerAbortController) {
      handlerAbortController.abort();
      handlerAbortController = null;
    }
    for (const timerId of debounceTimers) {
      clearTimeout(timerId);
    }
    debounceTimers.clear();
  };

  const attachHandlers = (config: Configuration): boolean => {
    try {
      detachHandlers();
      const maps = buildDetailMaps(config);
      events = maps.events;
      bufferedEvents = maps.bufferedEvents;
      refreshEvents = maps.refreshEvents;
      bufferBools = {};

      handlerAbortController =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      const signal = handlerAbortController?.signal;

      const configuredEvents = Array.isArray(config.events)
        ? new Set(config.events)
        : null;

      const docEventsToAttach: Array<string> = Object.keys(events).filter(
        (ev) => !configuredEvents || configuredEvents.has(ev),
      );
      if (configuredEvents) {
        const knownBuckets = new Set<string>([
          ...Object.keys(events),
          ...Object.keys(bufferedEvents),
          ...Object.keys(refreshEvents),
          ...windowEvents,
        ]);
        for (const ev of configuredEvents) {
          if (!knownBuckets.has(ev)) {
            docEventsToAttach.push(ev);
          }
        }
      }

      docEventsToAttach.forEach(function (ev) {
        document.addEventListener(
          ev,
          function (e) {
            packager.packageLog(
              e,
              defineCustomDetails(config, ev as Events.AllowedEvents),
            );
          },
          signal ? { capture: true, signal } : true,
        );
      });

      intervalEvents
        .filter((ev) => !configuredEvents || configuredEvents.has(ev))
        .forEach(function (ev) {
          document.addEventListener(
            ev,
            function (e) {
              packager.packageIntervalLog(e);
            },
            signal ? { capture: true, signal } : true,
          );
        });

      (Object.keys(bufferedEvents) as Events.BufferedEvents[])
        .filter((ev) => !configuredEvents || configuredEvents.has(ev))
        .forEach(function (ev) {
          bufferBools[ev] = true;
          const passive = ev === "wheel" || ev === "scroll";

          self.addEventListener(
            ev,
            function (e) {
              if (bufferBools[ev]) {
                bufferBools[ev] = false;
                packager.packageLog(e, defineCustomDetails(config, ev));
                const timerId = setTimeout(function () {
                  debounceTimers.delete(timerId);
                  bufferBools[ev] = true;
                }, config.resolution);
                debounceTimers.add(timerId);
              }
            },
            signal
              ? { capture: true, passive, signal }
              : passive
                ? { capture: true, passive: true }
                : true,
          );
        });

      (Object.keys(refreshEvents) as Events.RefreshEvents[])
        .filter((ev) => !configuredEvents || configuredEvents.has(ev))
        .forEach(function (ev) {
          document.addEventListener(
            ev,
            function (e) {
              packager.packageLog(e, defineCustomDetails(config, ev));
            },
            signal ? { capture: true, signal } : true,
          );
        });

      windowEvents
        .filter((ev) => !configuredEvents || configuredEvents.has(ev))
        .forEach(function (ev) {
          self.addEventListener(
            ev,
            function (e) {
              // A capture listener on window also sees every element's focus and
              // blur on the way down; the document listener already logs those.
              // Window load targets the document, so it passes too.
              if (e.target !== self && e.target !== document) return;
              packager.packageLog(e, function () {
                return { window: true };
              });
            },
            signal ? { capture: true, signal } : true,
          );
        });

      return true;
    } catch {
      return false;
    }
  };

  return {
    attachHandlers,
    detachHandlers,
  };
}

const defaultHandlers = createHandlerManager({
  packageLog: (e, detailFcn) => packageLog(e, detailFcn),
  packageIntervalLog: (e) => packageIntervalLog(e),
});

export function detachHandlers(): void {
  defaultHandlers.detachHandlers();
}

/**
 * Hooks the event handlers for each event type of interest.
 * @param  {Configuration} config Configuration singleton to use.
 * @return {boolean}        Whether the operation succeeded
 */
export function attachHandlers(config: Configuration): boolean {
  return defaultHandlers.attachHandlers(config);
}
