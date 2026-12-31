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
  frameWidthPx?: number;
  onAcceptOffer: () => void;
  onDeclineOffer: () => void;
  onDismissNotice: () => void;
}

export const DrawOfferBanner: React.FC<DrawOfferBannerProps> = ({
  pendingOffer,
  isEvaluatingHumanOffer,
  decisionNotice,
  gameMode,
  frameWidthPx,
  onAcceptOffer,
  onDeclineOffer,
  onDismissNotice,
}) => {
  if (!isEvaluatingHumanOffer && !pendingOffer && !decisionNotice) {
    return null;
  }

  const widthStyle = frameWidthPx
    ? { width: `${frameWidthPx}px`, maxWidth: '100%' }
    : undefined;

  // 1. Human offered draw -> AI is actively calculating response
  if (isEvaluatingHumanOffer) {
    return (
      <div
        data-testid="draw-evaluating-banner"
        role="status"
        aria-live="polite"
        style={widthStyle}
        className="w-full px-3.5 py-2.5 rounded-xl bg-[#1A241E] border border-[#C6923A]/65 flex items-center justify-between gap-3 text-xs shadow-[0_6px_20px_rgba(0,0,0,0.35)]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-7 h-7 rounded-lg bg-[#272116] border border-[#C6923A]/70 text-[#C6923A] font-mono font-bold text-xs flex items-center justify-center shrink-0 animate-pulse"
          >
            ½
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-[#F4EFE6] truncate">
              Draw Offer Sent · AI Evaluating Position...
            </div>
            <div className="text-[11px] text-[#A69F91] truncate">
              Calculating material balance, tactics, and winning chances
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Active incoming draw offer (from AI or Pass-and-Play opponent)
  if (pendingOffer) {
    const isAiOffer = pendingOffer.initiator === 'ai' && gameMode === 'ai';
    const offerTitle = isAiOffer
      ? 'AI Offers a Draw'
      : `${pendingOffer.offeredByColor === 'w' ? 'White' : 'Black'} Offers a Draw`;

    return (
      <div
        data-testid="draw-offer-banner"
        role="region"
        aria-label={offerTitle}
        style={widthStyle}
        className="w-full px-3.5 py-2.5 rounded-xl bg-[#1D241C] border-2 border-[#C6923A] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-lg bg-[#C6923A]/15 border border-[#C6923A] text-[#C6923A] font-mono font-bold text-sm flex items-center justify-center shrink-0"
          >
            ½
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-sm font-bold text-[#F4EFE6]">
                {offerTitle}
              </span>
              <span className="text-[11px] font-mono text-[#C6923A] tabular-nums">
                Move {pendingOffer.fullMoveNumber} · ½–½
              </span>
            </div>
            <p className="text-xs text-[#D6CFC2] leading-snug">
              {pendingOffer.reason}{' '}
              <span className="text-[#948D7F]">
                Accept to split the point, or decline / move to play on.
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 sm:pl-2">
          <button
            type="button"
            data-testid="accept-draw-btn"
            onClick={onAcceptOffer}
            className="flex-1 sm:flex-initial h-9 px-3.5 rounded-lg bg-[#C6923A] hover:bg-[#D4A048] text-[#111815] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Accept Draw (½–½)
          </button>
          <button
            type="button"
            data-testid="decline-draw-btn"
            onClick={onDeclineOffer}
            className="h-9 px-3 rounded-lg bg-[#212E27] hover:bg-[#2C3D34] border border-[#3A4D42] text-[#F4EFE6] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Decline
          </button>
        </div>
      </div>
    );
  }

  // 3. Transient decision feedback notice (e.g., AI declined human draw offer)
  if (decisionNotice) {
    return (
      <div
        data-testid="draw-decision-notice"
        role="status"
        aria-live="polite"
        style={widthStyle}
        className="w-full px-3.5 py-2.5 rounded-xl bg-[#16201B] border border-[#34463C] flex items-center justify-between gap-3 text-xs"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-6 h-6 rounded-md bg-[#212E27] border border-[#3A4D42] text-[#C6923A] font-mono font-bold text-[11px] flex items-center justify-center shrink-0"
          >
            ½
          </span>
          <div className="min-w-0">
            <span className="font-semibold text-[#F4EFE6] mr-1.5">
              {decisionNotice.headline}
            </span>
            <span className="text-[#B8B1A3]">{decisionNotice.reason}</span>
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
    );
  }

  return null;
};
