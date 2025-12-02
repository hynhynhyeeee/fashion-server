const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// ★ DB 연결 설정 (비밀번호 확인 필수!)
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '730809', // 여기에 '730809' 입력하세요!
    database: 'fashion_jiok_db',
    connectionLimit: 10
});

// API 1: 매칭 카드 리스트 (나를 찜한 사람 우선 + 랜덤)
app.get('/api/matches/cards', async (req, res) => {
    const myId = req.query.userId || 1; 
    try {
        console.log(`[Card] 유저 ${myId}의 추천 카드 로딩 중...`);
        const [likedMe] = await db.query(`
            SELECT u.*, 'liked_me' as type 
            FROM users u
            JOIN likes l ON u.id = l.sender_id
            WHERE l.receiver_id = ? 
            AND u.id NOT IN (SELECT receiver_id FROM likes WHERE sender_id = ?)
        `, [myId, myId]);

        const [random] = await db.query(`
            SELECT *, 'random' as type FROM users
            WHERE id != ?
            AND id NOT IN (SELECT receiver_id FROM likes WHERE sender_id = ?)
            AND id NOT IN (SELECT sender_id FROM likes WHERE receiver_id = ?)
            ORDER BY RAND()
            LIMIT 20
        `, [myId, myId, myId]);

        res.json([...likedMe, ...random]);
    } catch (err) {
        console.error(err);
        res.status(500).send("DB Error");
    }
});

// API 2: 좋아요 누르기 (매칭 성사 체크)
app.post('/api/matches/like', async (req, res) => {
    const { myId, targetId } = req.body;
    try {
        await db.query(`INSERT IGNORE INTO likes (sender_id, receiver_id) VALUES (?, ?)`, [myId, targetId]);
        
        const [rows] = await db.query(`SELECT * FROM likes WHERE sender_id = ? AND receiver_id = ?`, [targetId, myId]);
        let isMatch = false;
        
        if (rows.length > 0) {
            isMatch = true;
            const [exist] = await db.query(`SELECT * FROM matches WHERE (user1_id=? AND user2_id=?) OR (user1_id=? AND user2_id=?)`, [myId, targetId, targetId, myId]);
            if(exist.length === 0) {
                await db.query(`INSERT INTO matches (user1_id, user2_id) VALUES (?, ?)`, [myId, targetId]);
            }
        }
        res.json({ success: true, isMatch });
    } catch (err) {
        console.error(err);
        res.status(500).send("Like Error");
    }
});

// API 3: 채팅/매칭 리스트 가져오기
app.get('/api/matches/list', async (req, res) => {
    const myId = req.query.userId || 1;
    try {
        const [rows] = await db.query(`
            SELECT 
                m.id as match_id,
                u.id as partner_id, u.name, u.image, u.style_score,
                msg.text as last_message,
                msg.created_at as last_message_time
            FROM matches m
            JOIN users u ON (CASE WHEN m.user1_id = ? THEN m.user2_id ELSE m.user1_id END) = u.id
            LEFT JOIN (
                SELECT match_id, text, created_at 
                FROM messages 
                WHERE id IN (SELECT MAX(id) FROM messages GROUP BY match_id)
            ) msg ON m.id = msg.match_id
            WHERE m.user1_id = ? OR m.user2_id = ?
            ORDER BY m.created_at DESC
        `, [myId, myId, myId]);

        const newMatches = rows.filter(r => !r.last_message);
        const conversations = rows.filter(r => r.last_message);
        res.json({ newMatches, conversations });
    } catch (err) {
        console.error(err);
        res.status(500).send("List Error");
    }
});

// API 4: 채팅방 나가기
app.post('/api/matches/leave', async (req, res) => {
    const { matchId } = req.body;
    try {
        await db.query(`DELETE FROM messages WHERE match_id = ?`, [matchId]);
        await db.query(`DELETE FROM matches WHERE id = ?`, [matchId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).send("Leave Error");
    }
});

// API 5: 메시지 전송
app.post('/api/chat/send', async (req, res) => {
    const { matchId, senderId, text } = req.body;
    try {
        await db.query(`INSERT INTO messages (match_id, sender_id, text) VALUES (?, ?, ?)`, [matchId, senderId, text]);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).send("Message Send Error");
    }
});

// API 6: 대화 내역 가져오기
app.get('/api/chat/messages', async (req, res) => {
    const matchId = req.query.matchId;
    try {
        const [rows] = await db.query(`SELECT * FROM messages WHERE match_id = ? ORDER BY created_at ASC`, [matchId]);
        res.json(rows);
    } catch (err) {
        res.status(500).send("Get Messages Error");
    }
});

// ★ 서버 실행 (이게 제일 마지막에 있어야 함!)
app.listen(3000, () => {
    console.log('🚀 서버 실행됨 (포트: 3000)');
});