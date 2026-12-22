import home from "../../messages/ko/home.json" with { type: "json" };
import { questionMessages } from "../question/messages";
import { runMessages } from "../run-detail/messages";

declare module "../i18n" {
  interface AppMessages {
    home: typeof home;
  }
}

export const homeMessages = { home, ...runMessages, ...questionMessages };
