import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Food } from "../api";
import { Icon, Spinner } from "../ui";

type Controls = { stop: () => void };

/** Live camera barcode scanner with a typed-number fallback. Calls onFound with the product. */
export function BarcodeScanner({ onFound }: { onFound: (food: Food) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<Controls | null>(null);
  const [scanning, setScanning] = useState(false);
  const [looking, setLooking] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function stop() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  }
  useEffect(() => stop, []);

  async function lookup(raw: string) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 14) {
      setError("A barcode number has 8 to 14 digits.");
      return;
    }
    setError(null);
    setLooking(true);
    try {
      onFound(await api.barcode(digits));
    } catch (e) {
      setCode(digits);
      setError(
        e instanceof ApiError && e.code === "barcode_not_found"
          ? `We couldn't find product ${digits}. Try Search or Quick add.`
          : (e as Error).message,
      );
    } finally {
      setLooking(false);
    }
  }

  async function start() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't open the camera. Type the number under the barcode instead.");
      return;
    }
    setScanning(true);
    try {
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]);
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
      let done = false;
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
        videoRef.current!,
        (result, _err, controls) => {
          if (!result || done) return;
          done = true;
          controls.stop();
          controlsRef.current = null;
          setScanning(false);
          navigator.vibrate?.(60);
          lookup(result.getText());
        },
      );
    } catch (e) {
      stop();
      const name = (e as { name?: string }).name;
      setError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Camera access is blocked. Allow the camera for this site in your browser settings, or type the number under the barcode."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera found. Type the number under the barcode instead."
            : "Couldn't start the camera. Type the number under the barcode instead.",
      );
    }
  }

  return (
    <div className="pane">
      <div className={`barcode-view${scanning ? " on" : ""}`}>
        <video ref={videoRef} muted playsInline aria-label="Camera preview" />
        {scanning && <span className="barcode-frame" aria-hidden="true" />}
      </div>
      {scanning ? (
        <>
          <p className="muted center">Hold the barcode inside the frame.</p>
          <button className="btn btn-block" onClick={stop}>
            Stop camera
          </button>
        </>
      ) : (
        <button className="scan-drop" onClick={start} disabled={looking}>
          <span className="scan-icon">
            <Icon name="barcode" size={32} />
          </span>
          <b>Scan a barcode</b>
          <span className="muted">For packaged foods and drinks. Free, with no daily limit.</span>
        </button>
      )}
      <form
        className="row gap barcode-manual"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(code);
        }}
      >
        <label className="field grow">
          <span>Or type the number under the barcode</span>
          <input inputMode="numeric" autoComplete="off" value={code} maxLength={16} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))} placeholder="e.g. 7290000066318" />
        </label>
        <button className="btn" disabled={looking || code.replace(/\D/g, "").length < 8}>
          {looking ? <Spinner label="Looking up" /> : "Look up"}
        </button>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <p className="fine">Product data from Open Food Facts, a free community database. Check the label if something looks off.</p>
    </div>
  );
}
