import team from "../../messages/ko/team.json" with { type: "json" };

declare module "../i18n" {
  interface AppMessages {
    team: typeof team;
  }
}

export const teamMessages = { team };
