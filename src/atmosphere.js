// Standard atmosphere (ISA) air-density model for the troposphere.
//
// Air density falls with altitude per the International Standard Atmosphere:
//   rho(h) = rho0 * (T / T0)^4.255,   T = T0 - L*h
// where T0 = 288.15 K, L = 0.0065 K/m lapse rate, valid for h <= 11 km
// (tropopause). Game altitudes stay well below the tropopause, so this single
// expression covers the whole flight envelope.
//
// Density is computed once per frame from altitude and used inside the dynamic
// pressure term 0.5*rho*S*v^2 — rho appears exactly once, so lift and drag
// share it without double-counting.

export const RHO0 = 1.2255;   // kg/m^3 at sea level (ISA)
const T0 = 288.15;            // K, sea-level temperature
const LAPSE_RATE = 0.0065;    // K/m temperature lapse rate
// Exponent g/(R*L) - 1 = 9.80665/(287.053*0.0065) - 1 = 4.2553
const EXPONENT = 4.2553;

export function airDensity(altitudeM) {
  if (altitudeM <= 0) return RHO0;
  const T = T0 - LAPSE_RATE * altitudeM;
  if (T <= 0) return RHO0; // clamp beyond tropopause (game altitudes < ~11 km)
  return RHO0 * Math.pow(T / T0, EXPONENT);
}