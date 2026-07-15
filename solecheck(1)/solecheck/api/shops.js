// POST /api/shops  { placeLabel }
// Runs server-side so the ANTHROPIC_API_KEY never reaches the browser.

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { placeLabel } = req.body || {};
  if (!placeLabel) {
    return res.status(400).json({ error: "Missing location" });
  }

  const prompt = `Use web search to find real sneaker consignment, resale, or streetwear shops near "${placeLabel}". Respond with ONLY a raw JSON object, no markdown fences, no preamble, matching exactly this shape:
{
  "shops": [
    {"name": string, "area": string, "note": string, "url": string}
  ]
}
Include up to 5 real shops you found through search. If you genuinely can't find any for this location, return {"shops": []}.`;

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
        max_tokens: 1000,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!anthropicRes.ok) {
      const errText = await anthropicRes.text();
      console.error("Anthropic API error:", errText);
      return res.status(502).json({ error: "Couldn't search for shops right now." });
    }

    const data = await anthropicRes.json();
    return res.status(200).json(data);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Something went wrong on our end." });
  }
}
