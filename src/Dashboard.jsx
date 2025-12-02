import React from 'react'
import { useEffect, useState } from "react";
import { fetchSessions } from "./api";

export default function Dashboard() {
    const [sessions, setSessions] = useState([]);
    const [loading, setLoading] = useState(false);   // <-- FIX
    const [err, setErr] = useState(null);           // <-- FIX (since you also call setErr)

    useEffect(() => {
        setLoading(true);

        fetchSessions(500)
            .then((res) => {
                if (res && res.sessions) setSessions(res.sessions);
                setLoading(false);
            })
            .catch((e) => {
                console.warn("fetchSessions err", e);

                if (String(e).toLowerCase().includes("401") ||
                    String(e).toLowerCase().includes("invalid token")) {
                    localStorage.removeItem("jwt");
                    window.location.reload();
                    return;
                }

                setErr(e.message || String(e));
                setLoading(false);
            });
    }, []);

    if (loading) {
        return <div style={{ padding: 12 }}>Loading sessions...</div>;
    }

    if (err) {
        return <div style={{ padding: 12, color: "red" }}>Error: {err}</div>;
    }

    return (
        <div style={{ padding: 12 }}>
            <h3>My Sessions</h3>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                    <tr><th>ID</th><th>Start</th><th>End</th><th>Duration</th><th>Score</th></tr>
                </thead>
                <tbody>
                    {sessions.map(s => (
                        <tr key={s.id}>
                            <td style={{ padding: 6 }}>{s.id}</td>
                            <td style={{ padding: 6 }}>{s.start_ts}</td>
                            <td style={{ padding: 6 }}>{s.end_ts}</td>
                            <td style={{ padding: 6 }}>{s.duration_sec}s</td>
                            <td style={{ padding: 6 }}>{s.final_score}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
