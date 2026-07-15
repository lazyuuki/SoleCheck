// POST /api/analyze  { base64, mediaType }
// Runs server-side so the ANTHROPIC_API_KEY never reaches the browser.

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { base64, mediaType } = req.body || {};
  if (!base64 || !mediaType) {
    return res.status(400).json({ error: "Missing image data" });
  }

  const prompt = `You are a sneaker authentication and resale-market analyst. Look at the photo of the sneaker, identify the exact brand, model, and colorway, then use web search to confirm the identification and find current resale listings for that exact shoe on StockX, GOAT, eBay, Flight Club, and the brand's own site.

Once you've searched, respond with ONLY a raw JSON object as your final message, no markdown fences, no preamble, matching exactly this shape:
{
  "brand": string,
  "model": string,
  "colorway": string,
  "confidence": "high" | "medium" | "low",
  "estimated_retail": string (e.g. "$170"),
  "condition_label": string (e.g. "Lightly worn", "Deadstock", "Heavily worn"),
  "condition_score": number 0-100,
  "flip_score": number 0-100 (how good a resale flip this pair is right now),
  "wear_score": number 0-100 (how much life is left to wear it comfortably/safely),
  "recommendation": "Sell" | "Wear" | "Either",
  "recommendation_note": string, one short sentence,
  "marketplace_prices": [
    {"platform": "StockX", "price": string, "url": string},
    {"platform": "GOAT", "price": string, "url": string},
    {"platform": "eBay", "price": string, "url": string},
    {"platform": "Flight Club", "price": string, "url": string},
    {"platform": "Brand site", "price": string, "url": string}
  ],
  "styling_suggestions": [string, string],
  "market_note": string, one short sentence on demand/trend
}
Use real URLs from your search results where you found them (a search results page or product page is fine); if you couldn't find a specific listing for a platform, use that platform's homepage URL and note the price as an estimate. If you cannot identify the exact model, give your best guess and set confidence to "low". Never leave a field blank.`;

  try {
    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 1500,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    });

    if (!anthropicRes.ok) {
      const errText = await anthropicRes.text();
      console.error("Anthropic API error:", errText);
      return res.status(502).json({ error: "The analyzer had trouble reading that photo." });
    }

    const data = await anthropicRes.json();
    return res.status(200).json(data);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Something went wrong on our end." });
  }
}
