export const POSITION_IDS = [
  'P',
  'C',
  '1B',
  '2B',
  'SS',
  '3B',
  'LF',
  'CF',
  'RF',
] as const;

export type PositionId = (typeof POSITION_IDS)[number];
export type HitType = 'line' | 'popup' | 'grounder';
export type SituationDifficulty = 'foundational' | 'intermediate' | 'advanced';
export type TeachingCategoryId =
  | 'cutoffs-relays'
  | 'backups-rotations'
  | 'force-plays'
  | 'fly-ball-priority'
  | 'rundowns'
  | 'bunt-defense'
  | 'first-third-defense'
  | 'double-plays'
  | 'base-coverage'
  | 'pitcher-catcher-responsibilities'
  | 'tag-ups-sacrifice-flies'
  | 'situational-alignment';

export interface Point {
  x: number;
  y: number;
}

export interface Target extends Point {
  tol: number;
  note?: string;
  enabled?: boolean;
  follow?: 'final' | 'step';
  followStep?: string;
}

export interface RunnersOn {
  first: boolean;
  second: boolean;
  third: boolean;
}

export type StartingBase = 'first' | 'second' | 'third';
export type RunnerDestination = 'hold' | 'second' | 'third' | 'home' | 'out';
export type BatterResult = 'at_bat' | 'out' | 'first' | 'second' | 'third' | 'home';
export type PlayResult =
  | 'pitch'
  | 'stolen_base'
  | 'caught_stealing'
  | 'single'
  | 'double'
  | 'triple'
  | 'home_run'
  | 'ground_rule_double'
  | 'groundout'
  | 'caught_fly'
  | 'caught_line'
  | 'sacrifice_bunt'
  | 'squeeze_bunt'
  | 'sacrifice_fly'
  | 'fielders_choice'
  | 'double_play'
  | 'error'
  | 'other';
export type OutType = 'force' | 'tag' | 'catch' | 'batter_first' | 'other';

export interface SituationPlayOutcome {
  result: PlayResult;
  batterResult: BatterResult;
  outsRecorded: 0 | 1 | 2 | 3;
  batterOutType?: OutType;
  batterOutOrder?: 1 | 2 | 3;
  reviewStatus: 'ready' | 'needs_review';
}

export interface SituationRunnerOutcome {
  startingBase: StartingBase;
  result: RunnerDestination;
  outType?: OutType;
  outOrder?: 1 | 2 | 3;
  taggedUp: boolean;
}

export interface SituationAudience {
  baseDistance?: number;
  pitchingDistance?: number;
  ageMin?: number;
  ageMax?: number;
  teamId?: string;
  staffVariant?: string;
}

export interface PlayMovementSegment {
  path: Point[];
  durationMs?: number;
  stepId?: string;
  start?: {event:'step'|'pre_pitch'|'pitch_started'|'pitch_received'|'contact'|'previous_movement'|'ball_fielded'|'throw_started'|'throw_received';throwIndex?:number};
}
export interface SituationAnimation {
  playbackPolicy?: 'events-v1';
  delivery?: {durationMs:number;stepId?:string};
  version: 1 | 2;
  movements: Partial<Record<PositionId | 'batter' | StartingBase, PlayMovementSegment[]>>;
  battedBall: {type:'ground_ball'|'line_drive'|'fly_ball'|'pop_fly';start:Point;destination:Point;fielder?:PositionId | null;fielding?:'caught'|'ground';bounce?:{durationMs:number;distance:number;height:number};stepId?:string} | null;
  steps?: {id:string;name:string;timing?:'pre_pitch'}[];
  throwSteps?: (string | null)[];
  timingProfile?: 'distance-v1';
  throwTimings?: {from:PositionId;to:PositionId;durationMs:number;transferMs:number}[];
  runnerStarts?: Partial<Record<'batter' | StartingBase, Point>>;
  running?: {
    result: 'single' | 'double' | 'triple' | 'home_run' | 'out';
    destinations: Partial<Record<'batter' | StartingBase, StartingBase | 'hold' | 'home' | 'out'>>;
    taggedUp?: Partial<Record<StartingBase, boolean>>;
  };
}
export interface Situation {
  /** Optional instructional geometry/events; never part of correctness scoring. */
  boardAnimation?: SituationAnimation;
  variationNumber?: number;
  variationTagVersion?: number;
  variationSourceKey?: string;
  variationTagged?: boolean;
  key: string;
  /** Stable public identifier such as S01 or S21. The key remains internal. */
  displayCode?: string;
  ballLocation?: string;
  suggestedDivisions?: number[];
  audience?: SituationAudience;
  title: string;
  desc: string;
  /** Hit/play outcome such as Singles or Extra-base hits. */
  category: string;
  difficulty: SituationDifficulty;
  primaryCategory: TeachingCategoryId;
  relatedCategories: TeachingCategoryId[];
  outs: 0 | 1 | 2;
  runnersOn: RunnersOn;
  starts: Record<PositionId, Point>;
  targets: Record<PositionId, Target>;
  /** No-contact plays retain hit only as a legacy compatibility anchor. */
  playKind?: 'contact' | 'no_contact';
  hit: Point;
  hitType: HitType;
  /** Legacy animation value retained until all clients use structured outcomes. */
  batterAdvance: number;
  playOutcome?: SituationPlayOutcome;
  runnerOutcomes?: SituationRunnerOutcome[];
  playSeq: PositionId[];
  playSeq2?: PositionId[];
  seqNote?: string;
}

export interface Player {
  playerId: string;
  name: string;
  number: string;
  password?: string;
}

export interface Team {
  id: string;
  name: string;
  displayName?: string;
  activeSeasonId?: string | null;
  activeSeasonName?: string | null;
  roster: Player[];
}

export interface Attempt {
  id?: string;
  runId?: string;
  assignmentId?: string;
  playerId: string;
  situationKey: string;
  situationRevision?: number | null;
  phase: 1 | 2;
  outcome?: 'passed' | 'failed' | 'abandoned';
  lifecycleStatus?: 'incomplete' | 'completed' | 'abandoned';
  abandonReason?: string | null;
  startedAt?: string;
  completedAt?: string;
  score?: number;
  total?: number;
  success?: boolean;
  triesUsed: number;
  timeElapsed: number;
  createdAt: string;
}
