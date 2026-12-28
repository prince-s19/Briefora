import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { StampSeal } from '@/components/ui/stamp-seal';

/**
 * Reusable local-only E-Signature & Verified Seal export controls.
 * Governing spec: docs/report-design-philosophy.md ("Verifiable Precision"); BP §6, §18; Fig 10.
 * Zero `@/core` or `@/infra` imports. Signatures stay strictly on this device.
 */

export type ESignatureMode = 'none' | 'typed' | 'drawn';

export interface ESignatureValue {
  freelancerName: string;
  clientOrCompanyName: string;
  signatureMode: ESignatureMode;
  typedSignature: string;
  signatureImageDataUrl?: string;
  includeVerifiedSeal: boolean;
}

export interface ESignatureControlsProps {
  value: ESignatureValue;
  onChange: (next: ESignatureValue) => void;
  defaultClientName?: string;
}

const CANVAS_WIDTH = 420;
const CANVAS_HEIGHT = 110;
const MAX_SIGNATURE_DATA_URL_LENGTH = 210_000;

function fillWhiteBackground(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.restore();
}

function getCanvasPoint(
  canvas: HTMLCanvasElement,
  event: ReactPointerEvent<HTMLCanvasElement>,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1;
  const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

export function ESignatureControls({
  value,
  onChange,
  defaultClientName = '',
}: ESignatureControlsProps) {
  const headingId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasInkRef = useRef(false);
  const [drawError, setDrawError] = useState<string | null>(null);

  useEffect(() => {
    if (value.signatureMode !== 'drawn') {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    fillWhiteBackground(ctx);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (value.signatureImageDataUrl) {
      const img = new Image();
      img.onload = () => {
        fillWhiteBackground(ctx);
        ctx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        hasInkRef.current = true;
      };
      img.src = value.signatureImageDataUrl;
    } else {
      hasInkRef.current = false;
    }
  }, [value.signatureMode, value.signatureImageDataUrl]);

  function handleModeChange(nextMode: ESignatureMode): void {
    setDrawError(null);
    onChange({
      ...value,
      signatureMode: nextMode,
    });
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    event.preventDefault();
    setDrawError(null);
    canvas.setPointerCapture(event.pointerId);
    const point = getCanvasPoint(canvas, event);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    ctx.lineTo(point.x + 0.01, point.y + 0.01);
    ctx.stroke();
    isDrawingRef.current = true;
    hasInkRef.current = true;
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!isDrawingRef.current) {
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) {
      return;
    }
    event.preventDefault();
    const point = getCanvasPoint(canvas, event);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  }

  function commitCanvasSignature(): void {
    if (!isDrawingRef.current) {
      return;
    }
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas || !hasInkRef.current) {
      return;
    }
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl.length > MAX_SIGNATURE_DATA_URL_LENGTH) {
        setDrawError('Signature image is too large. Please clear and draw a simpler signature.');
        return;
      }
      onChange({
        ...value,
        signatureImageDataUrl: dataUrl,
      });
    } catch {
      setDrawError('Unable to save drawn signature in this browser.');
    }
  }

  function handleClearCanvas(): void {
    setDrawError(null);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx) {
      fillWhiteBackground(ctx);
    }
    hasInkRef.current = false;
    const next: ESignatureValue = {
      freelancerName: value.freelancerName,
      clientOrCompanyName: value.clientOrCompanyName,
      signatureMode: value.signatureMode,
      typedSignature: value.typedSignature,
      includeVerifiedSeal: value.includeVerifiedSeal,
    };
    onChange(next);
  }

  const trimmedTyped = value.typedSignature.trim();
  const hasDrawn = Boolean(value.signatureImageDataUrl);

  return (
    <Card padding={3} aria-labelledby={headingId}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Text type="label" weight="semibold" id={headingId}>
            Sign-Off &amp; Verification Stamp
          </Text>
          {value.signatureMode === 'typed' && trimmedTyped.length > 0 ? (
            <Badge label="Typed signature ready" variant="neutral" />
          ) : null}
          {value.signatureMode === 'drawn' && hasDrawn ? (
            <Badge label="Drawn signature ready" variant="neutral" />
          ) : null}
        </HStack>

        <HStack gap={3} wrap="wrap">
          <TextInput
            label="Freelancer name"
            placeholder="e.g. Prince S"
            width="100%"
            value={value.freelancerName}
            onChange={(freelancerName) => {
              onChange({ ...value, freelancerName });
            }}
          />
          <TextInput
            label="Client name / company"
            placeholder={defaultClientName || 'Client or company name'}
            width="100%"
            value={value.clientOrCompanyName}
            onChange={(clientOrCompanyName) => {
              onChange({ ...value, clientOrCompanyName });
            }}
          />
        </HStack>

        <VStack gap={2}>
          <Text type="supporting" weight="medium" color="secondary">
            E-signature mode
          </Text>
          <HStack gap={2} wrap="wrap" role="group" aria-label="E-signature mode">
            <Button
              type="button"
              size="sm"
              variant={value.signatureMode === 'none' ? 'primary' : 'secondary'}
              label="None"
              aria-pressed={value.signatureMode === 'none'}
              onClick={() => {
                handleModeChange('none');
              }}
            />
            <Button
              type="button"
              size="sm"
              variant={value.signatureMode === 'typed' ? 'primary' : 'secondary'}
              label="Type to sign"
              aria-pressed={value.signatureMode === 'typed'}
              onClick={() => {
                handleModeChange('typed');
              }}
            />
            <Button
              type="button"
              size="sm"
              variant={value.signatureMode === 'drawn' ? 'primary' : 'secondary'}
              label="Draw signature"
              aria-pressed={value.signatureMode === 'drawn'}
              onClick={() => {
                handleModeChange('drawn');
              }}
            />
          </HStack>
        </VStack>

        {value.signatureMode === 'typed' ? (
          <VStack gap={2}>
            <TextInput
              label="Type your signature"
              placeholder={value.freelancerName || 'Your full name'}
              width="100%"
              value={value.typedSignature}
              onChange={(typedSignature) => {
                onChange({ ...value, typedSignature });
              }}
            />
            <Card variant="muted" padding={2} aria-live="polite">
              <Text type="supporting" color="secondary">
                Signing as:{' '}
                <span className="font-serif italic text-base text-primary">
                  {trimmedTyped.length > 0 ? trimmedTyped : 'Your signature preview'}
                </span>
              </Text>
            </Card>
          </VStack>
        ) : null}

        {value.signatureMode === 'drawn' ? (
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
              <Text type="supporting" color="secondary">
                Draw inside the box with your mouse or finger.
              </Text>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                label="Clear"
                onClick={handleClearCanvas}
              />
            </HStack>
            <div className="w-full max-w-[420px] overflow-hidden rounded border border-strong bg-white">
              <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                aria-label="Draw signature pad"
                className="block h-[110px] w-full cursor-crosshair touch-none bg-white"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={commitCanvasSignature}
                onPointerCancel={commitCanvasSignature}
                onPointerLeave={commitCanvasSignature}
              />
            </div>
            {drawError ? (
              <Card variant="red" padding={2}>
                <Text type="supporting" role="alert">
                  {drawError}
                </Text>
              </Card>
            ) : null}
          </VStack>
        ) : null}

        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <CheckboxInput
            label="Include Briefora Verified Seal"
            description="Adds a quote-backed verification stamp — not a legal notarization."
            value={value.includeVerifiedSeal}
            onChange={(includeVerifiedSeal) => {
              onChange({ ...value, includeVerifiedSeal });
            }}
          />
          {value.includeVerifiedSeal ? (
            <div className="shrink-0 py-1 pr-2" aria-hidden="true">
              <StampSeal
                text="VERIFIED"
                subtext="QUOTE"
                footer="LOCAL RECORD"
                tone="primary"
                rotate={-8}
                className="w-20 h-auto sm:w-24"
              />
            </div>
          ) : null}
        </HStack>

        <Text type="supporting" color="secondary">
          Date &amp; time are stamped automatically when you export. Signatures stay on this device
          only.
        </Text>
      </VStack>
    </Card>
  );
}
