from flask import Flask, request, jsonify, render_template
import sqlite3
import json
import os

app = Flask(__name__)

DATABASE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "quiz_clash.db"
)


# DATABASE CONNECTION
def get_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn


# CREATE & MIGRATE DATABASE TABLES
def initialize_database():
    conn = get_db()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS questions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            question TEXT NOT NULL,
            correct_answer TEXT NOT NULL,
            choices TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'GENERAL KNOWLEDGE'
        )
    """)

    # Safely add 'category' column if upgrading an existing quiz_clash.db
    columns = [row["name"] for row in conn.execute("PRAGMA table_info(questions)").fetchall()]
    if "category" not in columns:
        conn.execute(
            "ALTER TABLE questions ADD COLUMN category TEXT NOT NULL DEFAULT 'GENERAL KNOWLEDGE'"
        )

    conn.execute("""
        CREATE TABLE IF NOT EXISTS leaderboard (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_name TEXT NOT NULL,
            character TEXT NOT NULL,
            player_hearts INTEGER NOT NULL,
            max_streak INTEGER NOT NULL,
            time_seconds REAL NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.commit()
    conn.close()


initialize_database()


def parse_and_validate_question(data):
    if not isinstance(data, dict):
        return None, "No question data received."

    question = data.get("question", "")
    correct_answer = data.get("correctAnswer", "")
    choices = data.get("choices", [])
    category = data.get("category", "GENERAL KNOWLEDGE")

    if not isinstance(question, str) or not isinstance(correct_answer, str):
        return None, "Invalid question or answer format."

    question = question.strip()
    correct_answer = correct_answer.strip()
    category = category.strip().upper() if isinstance(category, str) and category.strip() else "GENERAL KNOWLEDGE"

    if not question or not correct_answer:
        return None, "Question and correct answer are required."

    if not isinstance(choices, list) or len(choices) != 4:
        return None, "Exactly four choices are required."

    if any(not isinstance(choice, str) or not choice.strip() for choice in choices):
        return None, "All choices must be filled in."

    choices = [choice.strip() for choice in choices]

    if len(set(choice.lower() for choice in choices)) != 4:
        return None, "All four choices must be different."

    if correct_answer.lower() not in [choice.lower() for choice in choices]:
        return None, "Correct answer must be one of the choices."

    return {
        "question": question,
        "correct_answer": correct_answer,
        "choices": choices,
        "category": category
    }, None


# HOME PAGE
@app.route("/")
def home():
    return render_template("Index.html")


# VALIDATE AND SAVE NEW QUESTION
@app.route("/api/validate-question", methods=["POST"])
def validate_question():
    parsed, error = parse_and_validate_question(request.get_json())
    if error:
        return jsonify({"success": False, "message": error}), 400

    conn = get_db()
    conn.execute("""
        INSERT INTO questions (question, correct_answer, choices, category)
        VALUES (?, ?, ?, ?)
    """, (
        parsed["question"],
        parsed["correct_answer"],
        json.dumps(parsed["choices"]),
        parsed["category"]
    ))
    conn.commit()
    conn.close()

    return jsonify({
        "success": True,
        "message": "Question successfully validated and saved!"
    })


# UPDATE EXISTING QUESTION
@app.route("/api/questions/<int:question_id>", methods=["PUT"])
def update_question(question_id):
    parsed, error = parse_and_validate_question(request.get_json())
    if error:
        return jsonify({"success": False, "message": error}), 400

    conn = get_db()
    cursor = conn.execute("""
        UPDATE questions
        SET question = ?, correct_answer = ?, choices = ?, category = ?
        WHERE id = ?
    """, (
        parsed["question"],
        parsed["correct_answer"],
        json.dumps(parsed["choices"]),
        parsed["category"],
        question_id
    ))
    conn.commit()
    updated = cursor.rowcount
    conn.close()

    if updated == 0:
        return jsonify({"success": False, "message": "Question not found."}), 404

    return jsonify({
        "success": True,
        "message": "Question updated successfully!"
    })


# GET SAVED QUESTIONS
@app.route("/api/questions", methods=["GET"])
def get_questions():
    conn = get_db()
    rows = conn.execute("SELECT * FROM questions ORDER BY id ASC").fetchall()
    conn.close()

    questions = []
    for row in rows:
        questions.append({
            "id": row["id"],
            "category": row["category"] or "GENERAL KNOWLEDGE",
            "question": row["question"],
            "correctAnswer": row["correct_answer"],
            "choices": json.loads(row["choices"])
        })

    return jsonify(questions)


# DELETE QUESTION
@app.route("/api/questions/<int:question_id>", methods=["DELETE"])
def delete_question(question_id):
    conn = get_db()
    cursor = conn.execute("DELETE FROM questions WHERE id = ?", (question_id,))
    conn.commit()
    deleted = cursor.rowcount
    conn.close()

    if deleted == 0:
        return jsonify({"success": False, "message": "Question not found."}), 404

    return jsonify({"success": True, "message": "Question deleted successfully!"})


# GET LEADERBOARD TOP 10
@app.route("/api/leaderboard", methods=["GET"])
def get_leaderboard():
    conn = get_db()
    rows = conn.execute("""
        SELECT id, player_name, character, player_hearts, max_streak, time_seconds
        FROM leaderboard
        ORDER BY player_hearts DESC, max_streak DESC, time_seconds ASC
        LIMIT 10
    """).fetchall()
    conn.close()

    scores = []
    for row in rows:
        scores.append({
            "id": row["id"],
            "playerName": row["player_name"],
            "character": row["character"],
            "playerHearts": row["player_hearts"],
            "maxStreak": row["max_streak"],
            "timeSeconds": row["time_seconds"]
        })

    return jsonify(scores)


# SAVE LEADERBOARD SCORE
@app.route("/api/leaderboard", methods=["POST"])
def save_leaderboard():
    data = request.get_json()
    if not isinstance(data, dict):
        return jsonify({"success": False, "message": "Invalid score payload."}), 400

    player_name = str(data.get("playerName", "PLAYER")).strip()[:16] or "PLAYER"
    character = str(data.get("character", "male")).strip()
    player_hearts = int(data.get("playerHearts", 0))
    max_streak = int(data.get("maxStreak", 0))
    time_seconds = round(float(data.get("timeSeconds", 0)), 1)

    conn = get_db()
    conn.execute("""
        INSERT INTO leaderboard (player_name, character, player_hearts, max_streak, time_seconds)
        VALUES (?, ?, ?, ?, ?)
    """, (player_name, character, player_hearts, max_streak, time_seconds))
    conn.commit()
    conn.close()

    return jsonify({"success": True})

# RESET LEADERBOARD
@app.route("/api/leaderboard", methods=["DELETE"])
def reset_leaderboard():
    conn = get_db()
    conn.execute("DELETE FROM leaderboard")
    conn.commit()
    conn.close()

    return jsonify({
        "success": True,
        "message": "Leaderboard cleared!"
    })

# RUN SERVER
if __name__ == "__main__":
    initialize_database()
    app.run(debug=True)