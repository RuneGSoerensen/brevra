const value = process.env.BREVRA_API_ORIGIN;
const backend = value ? URL.parse(value) : null;

if (
  !backend ||
  backend.protocol !== "https:" ||
  (value !== backend.origin && value !== backend.origin + "/")
) {
  throw new Error("Set BREVRA_API_ORIGIN to the HTTPS origin of the Render API.");
}

export const config = {
  rewrites: [
    { source: "/api/:path*", destination: backend.origin + "/api/:path*" },
  ],
};
