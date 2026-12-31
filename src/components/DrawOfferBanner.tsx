import React from 'react';
import {
  ActiveDrawOffer,
  DrawDecisionNotice,
} from '../chess/drawOffer';
import { GameMode } from '../chess/types';

interface DrawOfferBannerProps {
  pendingOffer: ActiveDrawOffer | null;
  isEvaluatingHumanOffer: boolean;
  decisionNotice: DrawDecisionNotice | null;
  gameMode: GameMode;
  onAcceptOffer: () => void;
  onDeclineOffer: () => void;
  onDismissNotice: () => void;
}

export const DrawOfferBanner: React.FC<DrawOfferBannerProps> = ({
  pendingOffer,
  isEvaluatingHumanOffer,
  decisionNotice,
  gameMode,
  onAcceptOffer,
  onDeclineOffer,
  onDismissNotice,
}) => {
  if (!isEvaluatingHumanOffer && !pendingOffer && !decisionNotice) {
    return null;
  }

  // 1. Human offered draw -> AI is actively calculating response (centered board overlay, zero layout shift)
  if (isEvaluatingHumanOffer) {
    return (
      <div
        data-testid="draw-evaluating-overlay"
        className="absolute inset-0 z-30 rounded-xl bg-[#0B100E]/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      >
        <div
          data-testid="draw-evaluating-banner"
          role="status"
          aria-live="polite"
          className="w-full max-w-[310px] px-4 py-3.5 rounded-xl bg-[#17211C]/95 border border-[#C6923A]/80 flex items-center gap-3 text-xs shadow-[0_16px_42px_rgba(0,0,0,0.75)]"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-lg bg-[#272116] border border-[#C6923A]/75 text-[#C6923A] font-mono font-bold text-sm flex items-center justify-center shrink-0 animate-pulse"
          >
            ½
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-[#F4EFE6]">
              AI Evaluating Draw Offer...
            </div>
            <div className="text-[11px] text-[#A69F91] mt-0.5 leading-snug">
              Checking material balance and winning chances
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Active incoming draw offer -> Centered blocking popup over the chessboard (must be actioned)
  if (pendingOffer) {
    const isAiOffer = pendingOffer.initiator === 'ai' && gameMode === 'ai';
    const offerTitle = isAiOffer
      ? 'AI Offers a Draw'
      : `${pendingOffer.offeredByColor === 'w' ? 'White' : 'Black'} Offers a Draw`;

    return (
      <div
        data-testid="draw-offer-overlay"
        className="absolute inset-0 z-30 rounded-xl bg-[#0B100E]/68 backdrop-blur-[2px] flex items-center justify-center p-4"
      >
        <div
          data-testid="draw-offer-banner"
          role="alertdialog"
          aria-modal="true"
          aria-label={offerTitle}
          className="w-full max-w-[340px] rounded-2xl bg-[#17211C] border-2 border-[#C6923A] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.85)] text-center space-y-4"
        >
          <div className="flex flex-col items-center gap-2">
            <div
              aria-hidden="true"
              className="w-11 h-11 rounded-xl bg-[#C6923A]/15 border border-[#C6923A] text-[#C6923A] font-mono font-bold text-lg flex items-center justify-center shadow-[0_0_20px_rgba(198,146,58,0.18)]"
            >
              ½
            </div>
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#C6923A] tabular-nums">
              Move {pendingOffer.fullMoveNumber} · FIDE Draw Proposal
            </div>
            <h2
              className="text-xl font-bold text-[#F4EFE6] leading-tight"
              style={{ fontFamily: 'var(--font-display, Georgia, serif)' }}
            >
              {offerTitle}
            </h2>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs sm:text-sm text-[#E5DEC9] leading-relaxed">
              {pendingOffer.reason}
            </p>
            <p className="text-[11px] text-[#948D7F]">
              Accept to end the match in a draw, or decline to continue playing.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              data-testid="accept-draw-btn"
              onClick={onAcceptOffer}
              className="sm:flex-1 h-10 shrink-0 px-4 rounded-xl bg-[#C6923A] hover:bg-[#D4A048] active:bg-[#B5822D] text-[#111815] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shadow-sm"
            >
              Accept Draw (½–½)
            </button>
            <button
              type="button"
              data-testid="decline-draw-btn"
              onClick={onDeclineOffer}
              className="sm:w-28 h-10 shrink-0 px-4 rounded-xl bg-[#212E27] hover:bg-[#2C3D34] border border-[#3A4D42] text-[#F4EFE6] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
            >
              Decline
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Transient decision feedback notice (non-blocking floating toast over bottom edge of board frame, zero layout shift)
  if (decisionNotice) {
    return (
      <div className="absolute inset-x-3 bottom-3 z-25 pointer-events-none flex justify-center">
        <div
          data-testid="draw-decision-notice"
          role="status"
          aria-live="polite"
          className="pointer-events-auto w-full max-w-[460px] px-3.5 py-2.5 rounded-xl bg-[#16201B]/95 border border-[#C6923A]/55 shadow-[0_12px_32px_rgba(0,0,0,0.75)] flex items-center justify-between gap-3 text-xs backdrop-blur-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              className="w-6 h-6 rounded-md bg-[#212E27] border border-[#3A4D42] text-[#C6923A] font-mono font-bold text-[11px] flex items-center justify-center shrink-0"
            >
              ½
            </span>
            <div className="min-w-0 leading-snug">
              <span className="font-semibold text-[#F4EFE6] mr-1.5">
                {decisionNotice.headline}
              </span>
              <span className="text-[#C8C0B1]">{decisionNotice.reason}</span>
            </div>
          </div>
          <button
            type="button"
            data-testid="dismiss-draw-notice-btn"
            aria-label="Dismiss draw notice"
            onClick={onDismissNotice}
            className="px-2.5 py-1 rounded-lg bg-[#212E27] hover:bg-[#2B3B32] border border-[#34463C] text-[11px] font-medium text-[#D6CFC2] hover:text-[#F4EFE6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  return null;
};
