// src/pages/ShippingRequestsPage.jsx
import React from "react";
import ShippingKanban from "../components/ShippingKanban";

const sample = [
  { id: "1001", title: "Ship order 1001", description: "NY → SF" },
  { id: "1002", title: "Return 2003", description: "LA → Warehouse" },
  { id: "1003", title: "Pickup 3007", description: "Chicago" },
  { id: "1004", title: "Ship order 1005", description: "Austin → Boston" },
];

export default function ShippingRequestsPage() {
  const handleChange = ({ id, fromLane, toLane, newIndex }) => {
    // This runs when a card is moved.
    // For now we just log. Later you can call your backend API to persist.
    // Open DevTools → Console to see these logs when you drag cards.
    console.log("Card moved:", { id, fromLane, toLane, newIndex });
  };

  return (
    <div style={{ padding: 20 }}>
      <ShippingKanban tasks={sample} onChange={handleChange} />
    </div>
  );
}
