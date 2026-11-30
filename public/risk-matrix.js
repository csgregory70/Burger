const riskMatrix = {
  "matrix": [
    [
      "• This event is almost certain to occur.\n• Expected to happen multiple times during the project unless mitigated.\n• Would cause major schedule delay, cost overrun or safety impact.\n• Requires immediate action and top management attention.",
      "Very High",
      ">75%",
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
      ">50%",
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
      ">25%",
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
      ">10%",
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
      "<=10%",
      "VL",
      1,
      2,
      3,
      2,
      5,
      null,
      "Very High",
      "VH",
      0.75
    ]
  ],
  "exposureColors": [
    ["green", "yellow", "yellow", "red", "red"],
    ["green", "green", "yellow", "yellow", "red"],
    ["green", "green", "yellow", "yellow", "yellow"],
    ["green", "green", "green", "yellow", "yellow"],
    ["green", "green", "green", "green", "green"]
  ],
  "severity": [
    [
      "• Negligible",
      "• <5% Increase\n• <1% Decrease",
      "• 5-10% Increase\n• 1-3% Decrease",
      "• 10-20% Increase\n• 3-5% Decrease",
      "• >20% Increase\n• >5% Decrease"
    ],
    [
      "• Negligible",
      "• <1 month Ext.\n• <1 month Imp.",
      "• 1-3 month Ext.\n• 1-2 month Imp.",
      "• 3-6 month Ext.\n• 2-3 month Imp.",
      "• >6 month Ext.\n• >3 month Imp."
    ]
  ]
};
