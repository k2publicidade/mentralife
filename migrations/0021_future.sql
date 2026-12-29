-- Mentra Futuro: contagem de simulações por conta. Guarda só quando e quantas, nunca a pergunta nem valores.
CREATE TABLE future_simulations (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL,
 month TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,request_id)
);
CREATE INDEX future_simulations_month ON future_simulations(user_id,month);
