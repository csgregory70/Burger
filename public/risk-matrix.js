const riskMatrix = {
  "matrix": [
    [
      "• This event is almost certain to occur.\n• Expected to happen multiple times during the project unless mitigated.\n• Would cause major schedule delay, cost overrun or safety impact.\n• Requires immediate action and top management attention.",
      "Very High",
      "75% or higher",
      "VH",
      5,
      10,
      15,
      20,
      25,
      null,
      "Very Low",
      "VL",
      0
    ],
    [
      "• The event is likely to occur during the project.\n• Could cause significant cost or schedule impacts if not managed.\n• Needs active monitoring and detailed mitigation planning.\n• Senior management should be kept informed.",
      "High",
      "50% to 75%",
      "H",
      4,
      8,
      12,
      16,
      20,
      null,
      "Low",
      "L",
      0.1
    ],
    [
      "• The event may occur at some point in the project.\n• Could result in manageable impacts (cost, time, or performance).\n• Mitigation should be planned and reviewed periodically.\n• Routine project-level controls are usually sufficient.",
      "Medium",
      "25% to 50%",
      "M",
      3,
      6,
      9,
      12,
      15,
      null,
      "Medium",
      "M",
      0.25
    ],
    [
      "• The event is unlikely but possible.\n• Impact would be minor or easily absorbed within project contingency.\n• Requires only occasional monitoring or preventive checks.\n• Can generally be managed by standard procedures.",
      "Low",
      "10% to 25%",
      "L",
      2,
      4,
      6,
      8,
      10,
      null,
      "High",
      "H",
      0.5
    ],
    [
      "• The event is rare or has never occurred in similar projects.\n• Impact would be negligible even if it happens.\n• No immediate action required beyond recording and observation.\n• Suitable for acceptance with minimal monitoring.",
      "Very Low",
      "Up to 10%",
      "VL",
      1,
      2,
      3,
      4,
      5,
      null,
      "Very High",
      "VH",
      0.75
    ]
  ],
  "scoreThresholds": { "green": 8, "yellow": 16 },
  "severity": [
    ["$5,000,000", "$10,000,000", "$15,000,000", "$20,000,000", "$25,000,000"],
    ["20 days", "40 days", "60 days", "80 days", "100 days"]
  ]
};
