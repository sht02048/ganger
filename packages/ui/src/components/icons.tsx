import {
  AlignJustify,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleQuestionMark,
  CircleX,
  Clock,
  Contrast,
  Ellipsis,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  Info,
  Layers,
  ListTree,
  LogOut,
  MessageCircleQuestionMark,
  MessageSquare,
  PanelRight,
  Minus,
  Pencil,
  Play,
  Plus,
  Shield,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const THIN_STROKE_PX = 1.5;

function ThinIcon({ icon: Icon, size = 14 }: { icon: LucideIcon; size?: number }) {
  return <Icon aria-hidden="true" size={size} strokeWidth={THIN_STROKE_PX} absoluteStrokeWidth />;
}

function GlyphIcon({ icon: Icon, size = 16 }: { icon: LucideIcon; size?: number | undefined }) {
  return <Icon aria-hidden="true" size={size} strokeWidth={2} />;
}

export function AlertIcon() {
  return <ThinIcon icon={CircleAlert} />;
}

export function ChevronDownIcon() {
  return <ThinIcon icon={ChevronDown} />;
}

export function MinusIcon() {
  return <ThinIcon icon={Minus} />;
}

export function CheckIcon() {
  return <ThinIcon icon={Check} />;
}

export function CloseIcon() {
  return <ThinIcon icon={X} />;
}

export function InfoIcon() {
  return <ThinIcon icon={Info} size={16} />;
}

export function ChevronLeftIcon() {
  return <ThinIcon icon={ChevronLeft} size={16} />;
}

export function ChevronRightIcon() {
  return <ThinIcon icon={ChevronRight} size={16} />;
}

export function ExternalIcon() {
  return <ThinIcon icon={ExternalLink} />;
}

export function EditIcon() {
  return <ThinIcon icon={Pencil} />;
}

export function UnknownIcon() {
  return <ThinIcon icon={CircleQuestionMark} />;
}

export function PlusIcon() {
  return <ThinIcon icon={Plus} />;
}

export function MoreIcon() {
  return <ThinIcon icon={Ellipsis} />;
}

export function AllWorkspacesIcon() {
  return <GlyphIcon icon={Layers} size={18} />;
}

export function GroupedViewIcon() {
  return <ThinIcon icon={ListTree} size={16} />;
}

export function FlatViewIcon() {
  return <ThinIcon icon={AlignJustify} size={16} />;
}

export function RunIcon() {
  return <GlyphIcon icon={Play} />;
}

export function QuestionIcon({ size }: { size?: number }) {
  return <GlyphIcon icon={MessageCircleQuestionMark} size={size} />;
}

export function TeamIcon() {
  return <GlyphIcon icon={Users} />;
}

export function BoardIcon() {
  return <GlyphIcon icon={MessageSquare} />;
}

export function SidePaneIcon() {
  return <GlyphIcon icon={PanelRight} />;
}

export function PartialIcon() {
  return <ThinIcon icon={Contrast} />;
}

export function PullRequestIcon() {
  return <GlyphIcon icon={GitPullRequest} />;
}

export function HumanCheckIcon({ size }: { size?: number }) {
  return <GlyphIcon icon={CircleCheck} size={size} />;
}

export function PermissionIcon({ size }: { size?: number }) {
  return <GlyphIcon icon={Shield} size={size} />;
}

export function ArrowUpRightIcon() {
  return <ThinIcon icon={ArrowUpRight} />;
}

export function MergeIcon() {
  return <GlyphIcon icon={GitMerge} size={14} />;
}

export function CheckPassedIcon() {
  return <ThinIcon icon={CircleCheck} size={16} />;
}

export function CheckFailedIcon() {
  return <ThinIcon icon={CircleX} size={16} />;
}

export function NoticeIcon() {
  return <ThinIcon icon={CircleAlert} size={16} />;
}

export function ClockIcon() {
  return <ThinIcon icon={Clock} />;
}

export function JoinedIcon() {
  return <ThinIcon icon={Users} />;
}

export function LeftIcon() {
  return <ThinIcon icon={LogOut} />;
}
