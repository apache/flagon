/**
 * @jest-environment jsdom
 */
/*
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
import { jest } from "@jest/globals";

jest.unstable_mockModule("@/packageLogs", () => ({
  packageLog: jest.fn(),
}));

import {
  attachHandlers,
  defineCustomDetails,
  extractKeyboardDetails,
  extractInputDetails,
  extractChangeDetails,
} from "@/attachHandlers";
import { Events } from "@/types";
import { Configuration } from "@/configure";
import { packageLog } from "@/packageLogs";
import * as packageLogs from "@/packageLogs";

const config = Configuration.getInstance();

describe("attachHandlers", () => {
  beforeEach(() => config.reset());

  it("attaches all the event handlers without duplicates", (done) => {
    let duplicateEvents = 0;
    const missingDocumentEvents: Events.AllowedEvents[] = [
      "click",
      "dblclick",
      "mousedown",
      "mouseup",
      "focus",
      "blur",
      "input",
      "change",
      "dragstart",
      "dragend",
      "drag",
      "drop",
      "keydown",
      "mouseover",
      "submit",
    ];
    const missingWindowEvents: (Events.WindowEvents | Events.BufferedEvents)[] =
      ["wheel", "scroll", "resize", "load", "blur", "focus"];
    const missingIntervalEvents: Events.IntervalEvents[] = [
      "click",
      "focus",
      "blur",
      "input",
      "change",
      "mouseover",
      "submit",
    ];
    const missingDocumentAndIntervalEvents = missingDocumentEvents.concat(
      missingIntervalEvents,
    );

    // Acts as a kind of Proxy for addEventListener. Keeps track of added listeners.
    const listenerHook =
      (eventList: Events.AllowedEvents[]) => (ev: Events.AllowedEvents) => {
        const evIndex = eventList.indexOf(ev);
        if (evIndex !== -1) {
          eventList.splice(evIndex, 1);
        } else {
          duplicateEvents++;
        }
      };
    jest
      .spyOn(document, "addEventListener")
      .mockImplementation(
        listenerHook(missingDocumentAndIntervalEvents) as any,
      );
    jest
      .spyOn(window, "addEventListener")
      .mockImplementation(listenerHook(missingWindowEvents) as any);
    config.update({ logDetails: true });

    attachHandlers(config);

    expect(duplicateEvents).toBe(0);
    expect(missingDocumentAndIntervalEvents.length).toBe(0);
    expect(missingWindowEvents.length).toBe(0);

    done();
  });

  // Regression: focus/blur listen on document (element focus) and on window
  // (window focus), both in the capture phase. A window capture listener also
  // sees every element's focus on its way down, so each was logged twice.
  it("logs element and window focus/blur once each", () => {
    jest.restoreAllMocks();
    const spy = jest
      .spyOn(packageLogs, "packageLog")
      .mockImplementation(() => true);
    attachHandlers(config);
    const logged = () => spy.mock.calls.map(([e]) => (e as Event).type);

    const button = document.createElement("button");
    document.body.appendChild(button);
    button.dispatchEvent(new FocusEvent("focus"));
    button.dispatchEvent(new FocusEvent("blur"));
    expect(logged()).toEqual(["focus", "blur"]);

    window.dispatchEvent(new FocusEvent("focus"));
    window.dispatchEvent(new FocusEvent("blur"));
    expect(logged()).toEqual(["focus", "blur", "focus", "blur"]);
  });

  it("debounces bufferedEvents", (done) => {
    let testingEvent = false;
    const bufferedEvents: Events.BufferedEvents[] = [
      "wheel",
      "scroll",
      "resize",
    ];
    const rate = 500;
    jest
      .spyOn(global.document, "addEventListener")
      .mockImplementation(() => {});
    // Tries to call an event 3 times. Twice in quick succession, then once after the set delay.
    // Number of actual calls to packageLog are recorded in callCount. Should amount to exactly 2 calls.
    const listenerHook = (ev: string, fn: CallableFunction) => {
      if (
        !testingEvent &&
        bufferedEvents.indexOf(ev as Events.BufferedEvents) !== -1
      ) {
        testingEvent = true;
        fn();
        fn();
        setTimeout(() => {
          fn();
          expect(packageLog).toHaveBeenCalledTimes(2);
        }, rate + 1);
      }
    };
    jest
      .spyOn(global.window, "addEventListener")
      .mockImplementation(listenerHook as any);
    config.update({ resolution: rate });

    attachHandlers(config);

    done();
  });

  describe("defineDetails", () => {
    it("configures high detail events including input -> extractInputDetails", () => {
      config.update({ logDetails: true });
      expect(defineCustomDetails(config, "input")).toBe(extractInputDetails);
      expect(defineCustomDetails(config, "keydown")).toBe(
        extractKeyboardDetails,
      );
      expect(defineCustomDetails(config, "change")).toBe(extractChangeDetails);

      config.update({ logDetails: false });
      expect(defineCustomDetails(config, "input")).toBeNull();
      expect(defineCustomDetails(config, "keydown")).toBeNull();
    });

    it("redacts details on password inputs", () => {
      const pwInput = document.createElement("input");
      pwInput.type = "password";
      pwInput.value = "super-secret";

      const textInput = document.createElement("input");
      textInput.type = "text";
      textInput.value = "hello";

      const keyEvt = new KeyboardEvent("keydown", { key: "s", code: "KeyS" });
      Object.defineProperty(keyEvt, "target", { value: pwInput });
      expect(extractKeyboardDetails(keyEvt)).toBeNull();

      const inputEvt = new Event("input") as InputEvent;
      Object.defineProperty(inputEvt, "target", { value: pwInput });
      expect(extractInputDetails(inputEvt)).toBeNull();

      const normalInputEvt = new Event("input") as InputEvent;
      Object.defineProperty(normalInputEvt, "target", { value: textInput });
      expect(extractInputDetails(normalInputEvt)).toEqual({ value: "hello" });

      const changeEvt = new Event("change") as unknown as Events.ChangeEvent;
      Object.defineProperty(changeEvt, "target", { value: pwInput });
      expect(extractChangeDetails(changeEvt)).toBeNull();

      const normalChangeEvt = new Event(
        "change",
      ) as unknown as Events.ChangeEvent;
      Object.defineProperty(normalChangeEvt, "target", { value: textInput });
      expect(extractChangeDetails(normalChangeEvt)).toEqual({ value: "hello" });
    });

    it("scrubs details to [REDACTED] on elements with data-userale-redact or data-userale-mask", () => {
      const redactedInput = document.createElement("input");
      redactedInput.type = "text";
      redactedInput.setAttribute("data-userale-redact", "true");
      redactedInput.value = "my-secret-token";

      const keyEvt = new KeyboardEvent("keydown", { key: "m", code: "KeyM" });
      Object.defineProperty(keyEvt, "target", { value: redactedInput });
      expect(extractKeyboardDetails(keyEvt)).toEqual({
        key: "[REDACTED]",
        code: "[REDACTED]",
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      });

      const inputEvt = new Event("input") as InputEvent;
      Object.defineProperty(inputEvt, "target", { value: redactedInput });
      expect(extractInputDetails(inputEvt)).toEqual({ value: "[REDACTED]" });

      const changeEvt = new Event("change") as unknown as Events.ChangeEvent;
      Object.defineProperty(changeEvt, "target", { value: redactedInput });
      expect(extractChangeDetails(changeEvt)).toEqual({ value: "[REDACTED]" });
    });
  });
});
