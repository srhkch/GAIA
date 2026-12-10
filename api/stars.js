const saved = require("../cache/stars.json");

module.exports = (req, res) => {
  const stars = saved.stars || [];
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).json({
    ready: true,
    error: "",
    epoch: 2017.5,
    count: stars.length,
    stars,
  });
};
