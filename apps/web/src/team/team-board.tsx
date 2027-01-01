import * as stylex from "@stylexjs/stylex";
import { BoardEvent, BoardPost, BoardPosts, Button, Text } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { roomLabel } from "@ganger/app/team/model";
import type { BoardMeasure } from "@ganger/ui";
import type { BoardPostView } from "@ganger/app/team/model";
import type { TeamEvent } from "@ganger/core";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import { subjectParticle } from "../home/particle";
import type { TeamBoardQuery } from "./queries";

export const RECENT_POSTS = 30;

export function BoardUnreadNotice({ board, unreadable }: TeamBoardQuery) {
  const t = useTranslations("team.board");
  const { stamp } = useTime();
  if (!unreadable) return null;
  return (
    <Text variant="ui" as="p" tone="problem" role="status">
      {board == null ? t("unread") : t("unreadSince", { time: stamp(board.readAt, new Date()) })}
    </Text>
  );
}

export function TeamBoard({
  query,
  authorHref,
}: {
  query: TeamBoardQuery;
  authorHref?: ((author: string) => string) | undefined;
}) {
  const t = useTranslations("team.board");
  const [showsAll, setShowsAll] = useState(false);
  const { board, unreadable } = query;
  const posts = board?.posts ?? [];
  const hidden = showsAll ? 0 : Math.max(0, posts.length - RECENT_POSTS);
  const message =
    board === null
      ? t("none")
      : board === undefined
        ? unreadable
          ? null
          : t("reading")
        : posts.length === 0
          ? t("empty")
          : null;
  return (
    <div {...stylex.props(styles.board)}>
      {hidden === 0 ? null : (
        <div>
          <Button variant="ghost" compact onClick={() => setShowsAll(true)}>
            {t("older", { count: hidden })}
          </Button>
        </div>
      )}
      {message === null ? null : (
        <Text variant="ui" as="p" tone="muted">
          {message}
        </Text>
      )}
      {posts.length === 0 ? null : <PostList posts={posts} from={hidden} authorHref={authorHref} />}
      <BoardUnreadNotice {...query} />
    </div>
  );
}

export function PostList({
  posts,
  all = posts,
  from,
  measure,
  onAuthor,
  authorHref,
}: {
  posts: ReadonlyArray<BoardPostView>;
  all?: ReadonlyArray<BoardPostView>;
  from: number;
  measure?: BoardMeasure;
  onAuthor?: ((author: string) => void) | undefined;
  authorHref?: ((author: string) => string) | undefined;
}) {
  const t = useTranslations("team.board");
  const { stamp } = useTime();
  const eventText = useTeamEventText();
  const bySeq = new Map(all.map((post) => [post.seq, post]));
  const now = new Date();
  const replyText = (seq: number): string => {
    const target = bySeq.get(seq);
    return target === undefined
      ? t("replyToSeq", { seq })
      : t("replyTo", { name: target.author, text: target.body.trim().split("\n", 1)[0] ?? "" });
  };
  return (
    <BoardPosts label={t("label")} {...(measure === undefined ? {} : { measure })}>
      {posts.slice(from).map((post) => {
        const time = (
          <LabeledTime dateTime={post.createdAt} label={t("timeLabel")}>
            {stamp(post.createdAt, now)}
          </LabeledTime>
        );
        return post.event === null ? (
          <BoardPost
            key={post.seq}
            seq={post.seq}
            author={post.author}
            room={roomLabel(post.room)}
            to={post.to.length === 0 ? null : t("to", { names: post.to.join(", ") })}
            replyTo={post.replyTo === null ? null : replyText(post.replyTo)}
            time={time}
            labels={{ expand: t("expand"), collapse: t("collapse") }}
            attachments={{ label: t("attachments"), paths: post.attachments }}
            {...(authorHref === undefined ? {} : { authorHref: authorHref(post.author) })}
            {...(onAuthor === undefined ? {} : { onAuthor: () => onAuthor(post.author) })}
          >
            {post.body}
          </BoardPost>
        ) : (
          <BoardEvent key={post.seq} seq={post.seq} time={time}>
            {eventText(post.event) ?? post.body}
          </BoardEvent>
        );
      })}
    </BoardPosts>
  );
}

export function useTeamEventText(): (event: TeamEvent) => string | null {
  const t = useTranslations("team.board.event");
  return (event) => {
    if (event.kind === "note") return null;
    const text = t(event.kind === "joined" ? "joined" : leftMessage(event.how), {
      name: event.agent,
      particle: subjectParticle(event.agent),
    });
    return event.detail === "" ? text : t("withDetail", { text, detail: event.detail });
  };
}

function leftMessage(how: string): "done" | "retired" | "dead" | "left" {
  return how === "done" || how === "retired" || how === "dead" ? how : "left";
}

const styles = stylex.create({
  board: { display: "flex", flexDirection: "column", gap: space.s4, minWidth: 0 },
});
