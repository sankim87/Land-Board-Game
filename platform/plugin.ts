export type GameModeId = 'junction' | 'color-atlas';

export type QuestionType = 'choice' | 'ox' | 'short';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export interface CsvQuestion {
  id: string;
  rowNumber: number;
  question: string;
  answer: string;
  acceptedAnswers: string[];
  choices: string[];
  type: QuestionType;
  difficulty: DifficultyLevel;
  category?: string;
  hint?: string;
  explanation?: string;
  bonus?: 'GOLD';
}

export interface CsvValidationIssue {
  rowNumber: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface CsvParseResult {
  questions: CsvQuestion[];
  issues: CsvValidationIssue[];
  encoding: 'UTF-8' | 'EUC-KR';
  stats: {
    totalRows: number;
    validCount: number;
    byType: Record<QuestionType, number>;
    byDifficulty: Record<DifficultyLevel, number>;
    categories: string[];
  };
}

export interface RoomParticipant {
  id: string;
  name: string;
  pin: string;
  connected: boolean;
  disconnectedAt?: number | null;
  kicked?: boolean;
  isSpectator?: boolean;
  isBot?: boolean;
  botArchetype?: 'cooperative' | 'negotiator' | 'betrayer' | 'cartel' | 'quiet';
  joinedAt: number;
}

export interface QuizMistakeStat {
  questionId: string;
  question: string;
  answer: string;
  explanation?: string;
  category?: string;
  attempts: number;
  wrongCount: number;
  wrongRate: number;
}

export interface GameModePluginMeta {
  id: GameModeId;
  title: string;
  subtitle: string;
  status: 'active' | 'coming-soon';
  minPlayers: number;
  maxPlayers: number;
  recommendedMinutes: number;
  accentColor: string;
  bannerImage: string;
}

const ASSET_BASE =
  ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './').replace(
    /\/?$/,
    '/',
  );

export const PLATFORM_GAME_MODES: GameModePluginMeta[] = [
  {
    id: 'junction',
    title: '분기점',
    subtitle: '통행권과 크레딧으로 노선을 여는 3D 철도 협상 보드게임',
    status: 'active',
    minPlayers: 2,
    maxPlayers: 30,
    recommendedMinutes: 45,
    accentColor: '#066E50',
    bannerImage: `${ASSET_BASE}assets/junction-banner.jpg`,
  },
  {
    id: 'color-atlas',
    title: '컬러 아틀라스',
    subtitle: '퀴즈로 물감을 모아 육각 대륙을 칠하는 팀 영토전 · 진행자 화면 + 학생 휴대폰',
    status: 'active',
    minPlayers: 6,
    maxPlayers: 30,
    recommendedMinutes: 40,
    accentColor: '#2154B3',
    bannerImage: `${ASSET_BASE}assets/atlas-banner.jpg`,
  },
];
